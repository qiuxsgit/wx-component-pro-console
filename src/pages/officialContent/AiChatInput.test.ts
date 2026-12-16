import { Editor } from '@tiptap/react'
import { describe, expect, it } from 'vitest'
import { chatExtensions, chatText, insertSkill, slashAt, plainContent } from './AiChatInput'

function input(text: string) {
  const editor = new Editor({ element: null, extensions: chatExtensions, content: plainContent(text) })
  editor.commands.setTextSelection(editor.state.doc.content.size - 1)
  return editor
}

describe('写作助手输入', () => {
  it.each(['https:/', 'https://', 'https://example.org', 'https://example.org/改', 'www.example.org/'])('网址 %s 不触发菜单', text => {
    expect(slashAt(input(text).state)).toBeUndefined()
  })
  it('只替换光标前本次的斜杠和搜索词，保留前后中文', () => {
    const editor = input('改短/改后文')
    editor.commands.setTextSelection(5)
    const slash = slashAt(editor.state)
    expect(slash).toEqual({ from: 3, query: '改' })
    insertSkill(editor, 'rewrite', slash?.from)
    expect(chatText(editor.state.doc)).toEqual({ text: '改短后文', skill: 'rewrite' })
    expect(editor.state.selection.from).toBe(4)
    editor.commands.insertContent({ type: 'text', text: '一点' })
    insertSkill(editor, 'review')
    expect(editor.state.doc.firstChild?.childCount).toBe(3)
    expect(chatText(editor.state.doc)).toEqual({ text: '改短一点后文', skill: 'review' })
    editor.commands.deleteRange({ from: 5, to: 6 })
    expect(chatText(editor.state.doc)).toEqual({ text: '改短一点后文' })
  })
  it('粘贴按纯文本保留换行，不解析 HTML 或技能', () => {
    const text = '你好\n\n<b>/改稿</b>\n'
    expect(chatText(input(text).state.doc)).toEqual({ text })
  })
})
