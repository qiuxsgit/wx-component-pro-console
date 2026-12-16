import { closeHistory } from '@tiptap/pm/history'
import type { Editor } from '@tiptap/react'
import type { EditorState } from '@tiptap/pm/state'
import { ApiError } from '../../lib/api'
import type { AIRequest, ChatDeleteText, ChatImageEdit, ChatSettingsChange, ChatSkill } from '../../lib/officialAi'
import { commentLabels, type Article, type CommentSetting } from '../../lib/officialContent'
import { aiTarget, continuationTarget, documentBlocks, rewriteTarget, selectedAiText } from './aiEditor'
import { resolveQuote } from './aiReview'
import type { AiEditingState } from './useAiEditing'

export function chatContext(state: EditorState) {
  const target = aiTarget(state)
  state.doc.forEach((node, _, id) => {
    if (node.type.name === 'image') target.blocks[id] = { id, kind: 'image', text: node.attrs.alt || '' }
  })
  return {
    blocks: target.blocks, selection: selectedAiText(target),
    cursor: Math.min(state.selection.$from.index(0), state.doc.childCount - 1),
  }
}

export function canDeleteText(instruction: string) {
  const verb = /删(?!除线)|去掉|移除|去除|清除|拿掉|抹掉/.exec(instruction)
  if (!verb || /[吗呢？?]$/.test(instruction)) return false
  return !/不$|(?:不要|不用|别|不必|不想|不能|无需|是否|分析|讨论).{0,6}$/.test(instruction.slice(0, verb.index))
}

export function applyChatDelete(editor: Editor, sent: EditorState, edit: ChatDeleteText) {
  const { doc, selection } = sent
  if (editor.state.doc !== doc) throw new ApiError('文章已修改，请重新发送。', 409)
  const block = documentBlocks(doc)[edit.block]
  if (!block || block.kind === 'other' || !edit.quote.trim()) throw new ApiError('请选中要删除的正文文字。', 400)

  const selected = selection.$from.index(0) === edit.block && doc.textBetween(selection.from, selection.to, '\n') === edit.quote
  const range = selected ? selection : resolveQuote(doc, block, edit.quote)
  if (!range) throw new ApiError('无法唯一定位要删除的文字，请选中原文后重试。', 400)
  let { from, to } = range
  doc.nodesBetween(from, to, node => {
    if (node.attrs.card || node.type.name === 'image') throw new ApiError('请只选择文字，避开图片、小程序入口和公众号名片。', 400)
  })
  // 删除完整段落时连同段落节点一起移除，保留其他段落的样式。
  const start = doc.resolve(from)
  const end = doc.resolve(to)
  if (start.depth === 1 && end.depth === 1 && !start.parentOffset && end.parentOffset === end.parent.content.size) {
    from = start.before()
    to = end.after()
  }
  editor.view.dispatch(closeHistory(editor.state.tr).delete(from, to))
  editor.view.dispatch(closeHistory(editor.state.tr))
  const excerpt = [...edit.quote]
  return '已删除「' + (excerpt.length > 24 ? excerpt.slice(0, 24).join('') + '…' : edit.quote) + '」。可撤销。'
}

export function applyChatImageEdit(editor: Editor, edit: ChatImageEdit) {
  const { state } = editor
  const blocks = documentBlocks(state.doc)
  const source = blocks[edit.source]
  const target = blocks[edit.target]
  if (source?.node.type.name !== 'image' || !target || source === target || (edit.mode === 'swap' && target.node.type.name !== 'image')) {
    throw new ApiError('无法定位配图，请说明是第几张图或提供相邻文字。', 400)
  }
  const tr = closeHistory(state.tr)
  if (edit.mode === 'swap') {
    tr.replaceWith(source.from, source.to, target.node).replaceWith(target.from, target.to, source.node)
  } else {
    tr.delete(source.from, source.to)
    tr.insert(tr.mapping.map(edit.mode === 'before' ? target.from : target.to), source.node)
  }
  if (tr.doc.eq(state.doc)) return '配图已在指定位置，无需调整。'
  editor.view.dispatch(tr)
  editor.view.dispatch(closeHistory(editor.state.tr))
  return edit.mode === 'swap' ? '已互换两张配图，图注保持原位。可撤销。' : '已移动配图，正文文字不变。可撤销。'
}

export function commentFields(value: CommentSetting) {
  return { need_open_comment: value === 'off' ? 0 : 1, only_fans_can_comment: value === 'fans' ? 1 : 0 }
}

export function settingsChange({ digest, content_source_url, comments, cover_prompt }: ChatSettingsChange) {
  const patch: Partial<Article> = comments ? commentFields(comments) : {}
  const lines: string[] = []
  if (digest !== undefined) {
    patch.digest = digest
    lines.push(digest ? '已写入摘要「' + digest + '」' : '已清空摘要')
  }
  if (content_source_url !== undefined) {
    patch.content_source_url = content_source_url
    lines.push(content_source_url ? '已设置原文链接 ' + content_source_url : '已清空原文链接')
  }
  if (comments) lines.push(comments === 'off' ? '已关闭留言' : '已设置为' + commentLabels[comments])
  if (cover_prompt) lines.push('已发起封面生成，成功后会自动设为封面。')
  return { patch, reply: lines.join('\n') }
}

export function editCommand(state: EditorState, skill: Exclude<ChatSkill, 'compose' | 'image'>, instruction: string, title: string) {
  const request: AIRequest = { operation: skill === 'rewrite' ? 'write' : skill, title, instruction }
  if (skill === 'rewrite') {
    const target = rewriteTarget(state)
    request.selection = selectedAiText(target)
    let hasImage = false
    target.doc.nodesBetween(target.from, target.to, node => {
      if (node.attrs.card) throw new ApiError('选区含有小程序入口或公众号名片，请只选择要改写的文字。', 400)
      if (node.type.name === 'image') hasImage = true
    })
    if (hasImage) throw new ApiError('选区含有图片，请只选择要改写的文字。', 400)
    if (!request.selection) throw new ApiError('请先选中要修改的文字，或点击一个有文字的段落。', 400)
    return { request, target }
  }
  if (skill === 'continue') {
    const index = Math.min(state.selection.$to.index(0), state.doc.childCount - 1)
    const target = continuationTarget(state.doc, index)
    if (!title.trim() && !target.blocks.some(block => block.text.trim())) throw new ApiError('请先写标题或上文，再续写。', 400)
    request.context_heading = target.heading
    request.blocks = target.blocks
    return { request, target }
  }
  if (skill === 'write' && !state.selection.empty) throw new ApiError('请先在正文中点击插入位置，或选择改稿。', 400)
  const target = aiTarget(state, skill === 'format' ? 'selection' : 'all')
  if (target.blocks.some(block => block.text.trim())) request.blocks = target.blocks
  else if (skill === 'format' || skill === 'review' && !title.trim()) throw new ApiError('请先填写文章内容。', 400)
  return { request, target }
}

export function skillResult(state: AiEditingState) {
  const review = state.review?.map(({ issue, handled }) =>
    [issue.quote, issue.reason, issue.replacement, handled ?? '待处理'].filter(Boolean).join(' · ')).join('\n')
  const reply = state.message || (state.paragraphs ? '改稿待确认' : state.layout ? '排版待确认' : state.review ? '已完成审稿' : '')
  return { reply, output: state.output || review, skillCredit: state.credit }
}
