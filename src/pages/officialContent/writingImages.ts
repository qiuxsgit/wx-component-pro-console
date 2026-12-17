import { closeHistory } from '@tiptap/pm/history'
import type { Editor } from '@tiptap/react'
import { ApiError, type ApiPath } from '../../lib/api'
import { draftAssetURL, uploadContentFile, uploadDraftAsset, wechatImage } from '../../lib/officialContent'
import { listNodes, readNode } from '../../lib/projects'
import type { ProjectImage, ProjectRef } from '../../lib/officialAi'
import { documentBlocks } from './aiEditor'
import type { SourceImage } from './guidedCompose'

export function writingInstruction(text: string, images: SourceImage[]) {
  const captions = images.flatMap(({ caption }, i) => caption.trim() ? ['图' + (i + 1) + '：' + caption.trim()] : [])
  return [text, ...captions].join('\n')
}

export async function insertSourceImages(editor: Editor, path: ApiPath, platform: boolean, images: SourceImage[], replaceBlock?: number, positions?: number[], signal?: AbortSignal) {
  const { doc, selection, schema } = editor.state
  const replace = replaceBlock === undefined ? undefined : documentBlocks(doc)[replaceBlock]
  if (replaceBlock !== undefined && (images.length !== 1 || replace?.node.type.name !== 'image')) {
    throw new ApiError('请添加一张替换图，并指定要替换的正文配图。', 400)
  }
  const after = selection.$to.depth ? selection.$to.after(1) : selection.to
  if (!platform && images.some(image => image.file.size > 1024 * 1024)) {
    throw new ApiError('微信草稿的正文图片不能超过 1 MB，请压缩后再插入。', 400)
  }
  const nodes = await Promise.all(images.map(async ({ file, caption }) => {
    if (platform) {
      const { id } = await uploadDraftAsset(path, file)
      return schema.nodes.image.create({ src: draftAssetURL(path, id), draftAsset: id, alt: caption })
    }
    const src = wechatImage((await uploadContentFile(path, file)).url)
    if (!src) throw new ApiError('微信未返回可用的正文图片地址。', 400)
    return schema.nodes.image.create({ src, alt: caption })
  }))
  signal?.throwIfAborted()
  if (editor.isDestroyed || !editor.isEditable || editor.state.doc !== doc) {
    throw new ApiError('正文已修改，请重新选择插图位置。', 409)
  }
  const tr = closeHistory(editor.state.tr)
  if (replace) tr.setNodeMarkup(replace.from, null, { ...nodes[0].attrs, width: replace.node.attrs.width })
  else if (editor.isEmpty) tr.replaceWith(0, doc.content.size, nodes)
  else if (positions) {
    const ends: number[] = []
    doc.forEach((node, offset) => {
      if (node.type.name === 'image') return
      const count = ['bulletList', 'orderedList'].includes(node.type.name) ? node.childCount : 1
      for (let i = 0; i < count; i++) ends.push(offset + node.nodeSize)
    })
    nodes.forEach((node, i) => tr.insert(tr.mapping.map(ends[positions[i] - 1] ?? doc.content.size), node))
  } else tr.insert(after, nodes)
  editor.view.dispatch(tr)
  editor.view.dispatch(closeHistory(editor.state.tr))
}

export async function insertProjectImages(editor: Editor, path: ApiPath, platform: boolean, tid: string, refs: ProjectRef[],
  picks: ProjectImage[], signal?: AbortSignal) {
  const doc = editor.state.doc
  const invalid = new ApiError('项目图片已变更或不在授权范围内，请重新引用。', 409)
  const images: SourceImage[] = []
  for (const pick of picks) {
    signal?.throwIfAborted()
    const { project_id, node_id, version } = pick
    const scope = new Set(refs.filter(ref => ref.project_id === project_id).map(ref => ref.node_id))
    if (!scope.size) throw invalid
    const nodes = await listNodes(tid, project_id)
    let current = nodes.find(node => node.id === node_id)
    if (current?.kind !== 'image' || current.version !== version) throw invalid
    while (!scope.has('0') && !scope.has(current.id) && !scope.has(current.parent_id)) {
      const parent: string = current.parent_id
      current = nodes.find(node => node.id === parent)
      if (!current) throw invalid
    }
    signal?.throwIfAborted()
    const node = await readNode(tid, project_id, node_id)
    if (node.id !== node_id || node.kind !== 'image' || node.version !== version || !node.image) throw invalid
    const bytes = Uint8Array.from(atob(node.image), char => char.charCodeAt(0))
    const type = bytes[0] === 0x89 ? 'image/png' : 'image/jpeg'
    images.push({ file: new File([bytes], node.name, { type }), caption: node.name, role: 'body' })
  }
  signal?.throwIfAborted()
  if (editor.isDestroyed || editor.state.doc !== doc) throw new ApiError('正文已修改，请重新选择插图位置。', 409)
  await insertSourceImages(editor, path, platform, images, undefined, picks.map(item => item.after_paragraph), signal)
}
