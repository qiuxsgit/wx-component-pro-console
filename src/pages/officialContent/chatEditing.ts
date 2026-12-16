import type { EditorState } from '@tiptap/pm/state'
import { ApiError } from '../../lib/api'
import type { AIRequest, ChatSkill } from '../../lib/officialAi'
import { aiTarget, continuationTarget, rewriteTarget, selectedAiText } from './aiEditor'
import type { AiEditingState } from './useAiEditing'

export function chatContext(state: EditorState) {
  const target = aiTarget(state)
  return {
    blocks: target.blocks, selection: selectedAiText(target),
    cursor: Math.min(state.selection.$from.index(0), state.doc.childCount - 1),
  }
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
