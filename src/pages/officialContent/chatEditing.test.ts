import Image from '@tiptap/extension-image'
import { history, undo } from '@tiptap/pm/history'
import { Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { expect, it } from 'vitest'
import { articleCardNodes } from './ArticleCardNode'
import { applyChatDelete, applyChatImageEdit, canDeleteText, chatContext, editCommand, settingsChange, skillResult } from './chatEditing'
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
  expect(skillResult({ ...state, output: undefined, review: [{ id: 1, issue: { kind: 'typo', field: 'body', quote: '原文', replacement: '替换', reason: '理由' } }] }).output).not.toContain('待处理')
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

function illustratedArticle() {
  const image = Image.extend({ addAttributes() {
    return { ...this.parent?.(), draftAsset: { default: null } }
  } })
  const editor = new Editor({ element: null, extensions: [StarterKit, image], content: { type: 'doc', content: [
    { type: 'image', attrs: { src: '/assets/51', draftAsset: '51', width: '60%', alt: '我的截图' } },
    { type: 'paragraph', content: [{ type: 'text', text: '▲「统计」页面', marks: [{ type: 'bold' }] }] },
    { type: 'image', attrs: { src: '/assets/52', draftAsset: '52' } },
    { type: 'paragraph', content: [{ type: 'text', text: '▲「我的」页面' }] },
  ] } })
  editor.registerPlugin(history())
  return editor
}

it('对话按正文块标记配图，仅发送图片说明和周围文字', () => {
  const editor = illustratedArticle()
  expect(chatContext(editor.state).blocks).toEqual([
    { id: 0, kind: 'image', text: '我的截图' }, { id: 1, kind: 'paragraph', text: '▲「统计」页面' },
    { id: 2, kind: 'image', text: '' }, { id: 3, kind: 'paragraph', text: '▲「我的」页面' },
  ])
  editor.commands.selectAll()
  expect(editCommand(editor.state, 'format', '', '').request.blocks?.[0]).toEqual({ id: 0, kind: 'other', text: '' })
  editor.destroy()
})

it('统计和我的配图放反时只交换完整图片节点，保留图注和格式，一次撤销', () => {
  const editor = illustratedArticle()
  const original = editor.state.doc
  const [mine, statsCaption, stats, mineCaption] = original.content.content
  expect(applyChatImageEdit(editor, { type: 'image_edit', mode: 'swap', source: 2, target: 0 })).toContain('互换')
  expect(editor.state.doc.content.content).toEqual([stats, statsCaption, mine, mineCaption])
  undo(editor.state, editor.view.dispatch)
  expect(editor.state.doc.eq(original)).toBe(true)
  editor.destroy()
})

it('把配图移到指定块前后，跨段移动时正确处理偏移', () => {
  const editor = illustratedArticle()
  const [a, b, c, d] = editor.state.doc.content.content
  applyChatImageEdit(editor, { type: 'image_edit', mode: 'after', source: 0, target: 2 })
  expect(editor.state.doc.content.content).toEqual([b, c, a, d])
  applyChatImageEdit(editor, { type: 'image_edit', mode: 'before', source: 2, target: 0 })
  expect(editor.state.doc.content.content).toEqual([a, b, c, d])
  expect(applyChatImageEdit(editor, { type: 'image_edit', mode: 'before', source: 0, target: 1 })).toContain('已在')
  editor.destroy()
})

it('拒绝把图注当成图片互换或引用不存在的块', () => {
  const editor = illustratedArticle()
  const original = editor.state.doc
  for (const target of [0, 1, 9]) {
    expect(() => applyChatImageEdit(editor, { type: 'image_edit', mode: 'swap', source: 0, target })).toThrow('配图')
  }
  expect(editor.state.doc).toBe(original)
  editor.destroy()
})

it('只在明确提到删除时允许定位截图，不把普通提问或换图当成删除请求', () => {
  for (const instruction of ['去掉这段内容 你直接做掉就行了', '把文章最后一段删掉', '删除选中文字', '去掉最后的建议', '把不相关的这段删掉']) {
    expect(canDeleteText(instruction)).toBe(true)
  }
  for (const instruction of ['帮我看下截图', '替换第一张配图', '不要删除这段', '这段应该删掉吗？', '要不要删掉这段', '帮我分析一下删除这段的利弊', '删除线怎么用', '不删这段']) {
    expect(canDeleteText(instruction)).toBe(false)
  }
})

it('删除截图对应的整段，不留空行，保留相邻图片和样式并可一次撤销', () => {
  const editor = illustratedArticle()
  const sent = editor.state
  editor.commands.setTextSelection(3)
  expect(applyChatDelete(editor, sent, { type: 'delete_text', block: 3, quote: '▲「我的」页面' })).toContain('可撤销')
  expect(editor.state.doc.content.content).toEqual(sent.doc.content.content.slice(0, 3))
  undo(editor.state, editor.view.dispatch)
  expect(editor.state.doc.eq(sent.doc)).toBe(true)
  editor.destroy()
})

it('局部删除保留格式，拒绝过期、缺失、重复和非文字目标', () => {
  const editor = illustratedArticle()
  const sent = editor.state
  const edit = { type: 'delete_text', block: 1, quote: '统计' } as const
  expect(() => applyChatDelete(editor, sent, { ...edit, block: 0, quote: '我的截图' })).toThrow()
  expect(() => applyChatDelete(editor, sent, { ...edit, quote: '未找到' })).toThrow()
  applyChatDelete(editor, sent, edit)
  expect(editor.state.doc.child(1).textContent).toBe('▲「」页面')
  expect(editor.state.doc.child(1).firstChild?.marks[0].type.name).toBe('bold')
  expect(() => applyChatDelete(editor, sent, { ...edit, quote: '页面' })).toThrow()
  editor.view.dispatch(editor.state.tr.insertText('页面', 2))
  expect(() => applyChatDelete(editor, editor.state, { ...edit, quote: '页面' })).toThrow()
  editor.destroy()
})

it('删除发送时的跨段文字选区，光标移动不改变目标', () => {
  const editor = article()
  editor.commands.setTextSelection({ from: 3, to: 7 })
  const sent = editor.state
  editor.commands.setTextSelection(1)
  applyChatDelete(editor, sent, { type: 'delete_text', block: 0, quote: '段\n第' })
  expect(editor.state.doc.textContent).toBe('第一二段')
  editor.destroy()
})

it('即使模型照抄了选区文字，也不连带删除选区中的图片和小程序入口', () => {
  const editor = new Editor({ element: null, extensions: [StarterKit, ...articleCardNodes], content: { type: 'doc', content: [
    { type: 'paragraph', content: [
      { type: 'text', text: '前' }, { type: 'articleLink', attrs: { card: { kind: 'text', title: '记账' } } }, { type: 'text', text: '后' },
    ] },
  ] } })
  editor.commands.selectAll()
  const sent = editor.state
  expect(() => applyChatDelete(editor, sent, { type: 'delete_text', block: 0, quote: '前后' })).toThrow('小程序')
  expect(editor.state.doc).toBe(sent.doc)
  editor.destroy()

  const illustrated = illustratedArticle()
  illustrated.commands.setTextSelection({ from: 2, to: illustrated.state.doc.content.size - 1 })
  const selection = chatContext(illustrated.state)
  expect(() => applyChatDelete(illustrated, illustrated.state, {
    type: 'delete_text', block: selection.cursor, quote: selection.selection!,
  })).toThrow('图片')
  illustrated.destroy()
})
