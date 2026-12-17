import { Editor } from '@tiptap/react'
import { describe, expect, it } from 'vitest'
import { chatExtensions, chatText, insertSkill, referenceAt, slashAt, plainContent } from './AiChatInput'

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

it('路径文本不授予权限，行内项目和文件引用保留稳定 ID 并可整体删除', () => {
  const editor = input('@路径/文档.md')
  expect(chatText(editor.state.doc).refs).toBeUndefined()
  const refs = [
    { project_id: '9007199254740993', node_id: '0', label: '下单前' },
    { project_id: '2', node_id: '123', label: '规范/截图.png' },
  ]
  editor.commands.insertContent(refs.map(attrs => ({ type: 'reference', attrs })))
  insertSkill(editor, 'write')
  expect(chatText(editor.state.doc)).toMatchObject({ text: '@路径/文档.md', skill: 'write', refs })
  const pos = editor.state.selection.from
  editor.commands.deleteRange({ from: pos - 2, to: pos - 1 })
  expect(chatText(editor.state.doc).refs).toEqual(refs.slice(0, 1))
})

it('项目标签后输入 / 进入下级目录，选择文件后替换项目级授权', () => {
  const editor = input('文字')
  const project = { project_id: '1', node_id: '0', label: '下单前' }
  editor.commands.insertContent({ type: 'reference', attrs: project })
  editor.commands.insertContent({ type: 'text', text: '/需求/' })
  expect(chatText(editor.state.doc).refs).toBeUndefined()
  const match = referenceAt(editor.state)!
  expect(match).toEqual({ from: 3, query: '下单前/需求/' })
  const file = { ...project, node_id: '3', label: '下单前/需求/登录.md' }
  editor.commands.insertContentAt({ from: match.from, to: editor.state.selection.from }, { type: 'reference', attrs: file })
  expect(chatText(editor.state.doc)).toMatchObject({ text: '文字', refs: [file] })
})
