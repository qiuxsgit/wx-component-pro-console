import type { EditorState } from '@tiptap/pm/state'
import { ApiError } from '../../lib/api'
import type { AIRequest, ChatSettingsChange, ChatSkill } from '../../lib/officialAi'
import { commentLabels, type Article, type CommentSetting } from '../../lib/officialContent'
import { aiTarget, continuationTarget, rewriteTarget, selectedAiText } from './aiEditor'
import type { AiEditingState } from './useAiEditing'

export function chatContext(state: EditorState) {
  const target = aiTarget(state)
  return {
    blocks: target.blocks, selection: selectedAiText(target),
    cursor: Math.min(state.selection.$from.index(0), state.doc.childCount - 1),
  }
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
