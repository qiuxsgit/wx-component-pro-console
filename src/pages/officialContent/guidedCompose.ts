import { Fragment, type Node } from '@tiptap/pm/model'
import type { ApiPath } from '../../lib/api'
import { draftAssetURL, uploadDraftAsset } from '../../lib/officialContent'
import type { AICompose, AIRequest } from '../../lib/officialAi'
import { titleCover } from './articleArt'
import { afterParagraph } from './imagePlan'

export type SourceImage = { file: File; caption: string; role: 'body' | 'end' | 'cover' }
export type Turn = { answer: string; question: string }

// 追问期间保留原图供成稿使用，修改说明或用途不算重新添加。
export function pendingImages(images: SourceImage[], messages: { images: SourceImage[] }[]) {
  return images.filter(image => !messages.some(message => message.images.some(item => item.file === image.file)))
}

export function imageError(images: SourceImage[], files: File[]) {
  if (files.length + images.length > 4) return '一次创作最多添加 4 张图片。'
  if (files.some(file => !['image/jpeg', 'image/png'].includes(file.type) || file.size > 10 * 1024 * 1024)) {
    return '请使用不超过 10 MB 的 JPG 或 PNG 图片。'
  }
  return ''
}

export function buildBrief(turns: Turn[], answer: string, images: SourceImage[], direct: boolean): AIRequest {
  return {
    operation: 'compose', guided: direct ? 'write' : 'ask',
    instruction: JSON.stringify({
      对话: turns.map(turn => ({ 作者: turn.answer, 编辑追问: turn.question })),
      本次描述: answer.trim(),
      素材: images.map(({ caption, role }) => ({ 用途: { body: '正文', end: '文末', cover: '封面背景' }[role], 说明: caption.trim() })),
      要求: '根据实际资料完成图文。无明确小程序码、链接或配图时，不引导读者扫码、点链接或看图。无正文素材时，请在首行 JSON 的 image_request 提供具体插画描述 prompt 和适合插图的段落序号 after_paragraph（从 1 开始），正文不写配图指令。',
    }),
  }
}

type Asset = { id: string; role: 'body' | 'end' }

export function placeImages(doc: Node, path: ApiPath, assets: Asset[], positions: number[]) {
  const body = assets.filter(asset => asset.role === 'body')
  const after = body.map((_, i) => afterParagraph(doc, positions[i], (i + 1) / (body.length + 1)))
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
  const background = images.find(image => image.role === 'cover')
  if (title && background) {
    signal.throwIfAborted()
    try { cover = await titleCover(title, background.file) }
    catch { failures.push('封面制作失败') }
  }
  return { doc: placeImages(doc, path, assets, positions), cover, warning: failures.join('，') }
}
