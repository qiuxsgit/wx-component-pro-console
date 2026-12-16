import { Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { expect, it } from 'vitest'
import { chatContext, editCommand, settingsChange, skillResult } from './chatEditing'
import { editFields, platformArticleInput } from './draftEditing'

function article() {
  return new Editor({ element: null, extensions: [StarterKit], content: { type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: '第一段' }] },
    { type: 'paragraph', content: [{ type: 'text', text: '第二段' }] },
  ] } })
}

it('keeps the original editing target when the caret moves during chat', () => {
  const editor = article()
  const sent = editor.state
  editor.commands.setTextSelection(7)
  expect(chatContext(sent)).toMatchObject({ cursor: 0, selection: undefined })
  const { request, target } = editCommand(sent, 'rewrite', '精简', '')
  expect(request).toMatchObject({ operation: 'write', selection: '第一段' })
  expect(editor.state.doc).toBe(target.doc)
  expect(chatContext(editor.state).cursor).toBe(1)
  editor.view.dispatch(editor.state.tr.insertText('新'))
  expect(editor.state.doc).not.toBe(target.doc)
  editor.destroy()
})

it('uses only selected text and preserves cancelled candidates as conversation context', () => {
  const editor = article()
  editor.commands.setTextSelection({ from: 6, to: 8 })
  const { request, target } = editCommand(editor.state, 'rewrite', '用第二个思路', '例子')
  expect(chatContext(editor.state).selection).toBe('第二')
  expect(request.selection).toBe('第二')
  expect(() => editCommand(editor.state, 'write', '插入', '')).toThrow('插入位置')
  const state = { status: 'done', stage: 'write', request, target, output: '候选二' } as const
  expect(skillResult({ ...state, paragraphs: ['候选二'] }).reply).toContain('待确认')
  expect(skillResult({ ...state, message: '已取消改稿。' })).toMatchObject({ reply: '已取消改稿。', output: '候选二' })
  editor.destroy()
})

it('聊天设置直接写入平台稿和微信稿字段，正文不变', () => {
  const original = { content: '<p>正文</p>', digest: '旧摘要', content_source_url: 'https://example.org' }
  const { patch, reply } = settingsChange({ type: 'settings', digest: '新摘要', content_source_url: '', comments: 'fans', cover_prompt: '账本' })
  expect(patch).toEqual({ digest: '新摘要', content_source_url: '', need_open_comment: 1, only_fans_can_comment: 1 })
  expect(reply).toContain('仅粉丝')
  const article = { ...original, ...patch }
  expect(editFields(article, original)).toEqual(patch)
  expect(platformArticleInput({ article })).toEqual({ ...patch, content: original.content })
  expect(settingsChange({ type: 'settings', comments: 'all' }).patch).toEqual({ need_open_comment: 1, only_fans_can_comment: 0 })
  expect(settingsChange({ type: 'settings', comments: 'off' }).patch).toEqual({ need_open_comment: 0, only_fans_can_comment: 0 })
})
