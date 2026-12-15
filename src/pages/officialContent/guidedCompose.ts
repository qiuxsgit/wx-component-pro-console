import { Fragment, type Node } from '@tiptap/pm/model'
import type { ApiPath } from '../../lib/api'
import { draftAssetURL, uploadDraftAsset } from '../../lib/officialContent'
import type { AICompose, AIRequest } from '../../lib/officialAi'
import { articleArt, cardText } from './articleArt'

export type SourceImage = { file: File; caption: string; role: 'body' | 'end' | 'cover' }
export type Turn = { answer: string; question: string }

export function buildBrief(turns: Turn[], answer: string, images: SourceImage[], direct: boolean): AIRequest {
  return {
    operation: 'compose', guided: direct || turns.length >= 2 ? 'write' : 'ask',
    instruction: JSON.stringify({
      对话: turns.map(turn => ({ 作者: turn.answer, 编辑追问: turn.question })),
      本次描述: answer.trim(),
      素材: images.map(({ caption, role }) => ({ 用途: { body: '正文', end: '文末', cover: '封面背景' }[role], 说明: caption.trim() })),
      要求: '根据实际资料完成图文。无明确小程序码、链接或配图时，不引导读者扫码、点链接或看图。',
    }),
  }
}

type Asset = { id: string; role: 'body' | 'end' }

export function placeImages(doc: Node, path: ApiPath, assets: Asset[], positions: number[]) {
  const body = assets.filter(asset => asset.role === 'body')
  const blocks: number[] = []
  doc.forEach((node, _, i) => {
    const count = ['orderedList', 'bulletList'].includes(node.type.name) ? node.childCount : 1
    for (let n = 0; n < count; n++) blocks.push(i)
  })
  const after = body.map((_, i) => {
    const target = blocks[positions[i] - 1] ?? Math.floor(doc.childCount * (i + 1) / (body.length + 1))
    return doc.child(target).type.name === 'heading' ? Math.min(target + 1, doc.childCount - 1) : target
  })
  const children: Node[] = []
  const insert = ({ id }: Asset) => children.push(doc.type.schema.nodes.image.create({
    draftAsset: id, src: draftAssetURL(path, id), alt: '',
  }))
  doc.forEach((node, _, index) => {
    children.push(node)
    body.forEach((asset, i) => { if (after[i] === index) insert(asset) })
  })
  assets.filter(asset => asset.role === 'end').forEach(insert)
  return doc.copy(Fragment.fromArray(children))
}

export async function illustrate(doc: Node, path: ApiPath, images: SourceImage[], meta: AICompose, title: string, signal: AbortSignal) {
  const assets: Asset[] = []
  const failures: string[] = []
  let bodyIndex = 0
  const positions: number[] = []
  const upload = async (file: File, role: Asset['role']) => {
    signal.throwIfAborted()
    const position = role === 'body' ? meta.image_positions?.[bodyIndex++] : undefined
    try {
      const { id } = await uploadDraftAsset(path, file)
      assets.push({ id, role })
      if (role === 'body') positions.push(position ?? 0)
    } catch { failures.push(file.name + ' 上传失败') }
  }
  for (const { file, role } of images) {
    if (role !== 'cover') await upload(file, role)
  }
  let cover: File | undefined
  if (title) {
    signal.throwIfAborted()
    try { cover = await articleArt(title, 'cover', images.find(item => item.role === 'cover')?.file) }
    catch { failures.push('封面制作失败') }
  }
  if (!images.some(image => image.role === 'body')) {
    const text = cardText(doc.content.content.map(block => block.textContent), meta.digest || meta.title)
    try { await upload(await articleArt(text.length > 42 ? meta.title : text, 'body'), 'body') }
    catch { failures.push('重点配图制作失败') }
  }
  return { doc: placeImages(doc, path, assets, positions), cover, warning: failures.join('，') }
}
