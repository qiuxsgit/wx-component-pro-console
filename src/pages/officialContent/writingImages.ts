import { closeHistory } from '@tiptap/pm/history'
import type { Editor } from '@tiptap/react'
import { ApiError, type ApiPath } from '../../lib/api'
import { draftAssetURL, uploadContentFile, uploadDraftAsset, wechatImage } from '../../lib/officialContent'
import { documentBlocks } from './aiEditor'
import type { SourceImage } from './guidedCompose'

export function writingInstruction(text: string, images: SourceImage[]) {
  const captions = images.flatMap(({ caption }, i) => caption.trim() ? ['图' + (i + 1) + '：' + caption.trim()] : [])
  return [text, ...captions].join('\n')
}

export async function insertSourceImages(editor: Editor, path: ApiPath, platform: boolean, images: SourceImage[], replaceBlock?: number) {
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
  if (editor.isDestroyed || !editor.isEditable || editor.state.doc !== doc) {
    throw new ApiError('正文已修改，请重新选择插图位置。', 409)
  }
  const tr = closeHistory(editor.state.tr)
  if (replace) tr.setNodeMarkup(replace.from, null, { ...nodes[0].attrs, width: replace.node.attrs.width })
  else if (editor.isEmpty) tr.replaceWith(0, doc.content.size, nodes)
  else tr.insert(after, nodes)
  editor.view.dispatch(tr)
  editor.view.dispatch(closeHistory(editor.state.tr))
}
