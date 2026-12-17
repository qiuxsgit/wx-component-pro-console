import { AuditOutlined, EditOutlined, FileTextOutlined, FormOutlined, HolderOutlined, PictureOutlined, ReadOutlined } from '@ant-design/icons'
import type { Node as DocumentNode } from '@tiptap/pm/model'
import { TextSelection, type EditorState } from '@tiptap/pm/state'
import { EditorContent, Node, NodeViewWrapper, ReactNodeViewRenderer, useEditor, useEditorState, type Editor, type JSONContent } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { Button } from 'antd'
import { useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from 'react'
import { ReferenceChoices, useReferenceChoices, type Reference } from './ProjectReferences'
import './AiChatInput.css'

export const skills = {
  compose: { label: 'AI 成稿', icon: <FileTextOutlined />, hint: '描述主题，生成图文和封面' },
  write: { label: '写文案', icon: <FormOutlined />, hint: '在光标处写入新内容' },
  rewrite: { label: '改稿', icon: <EditOutlined />, hint: '改写选中文本或当前段落' },
  continue: { label: '续写', icon: <ReadOutlined />, hint: '接着光标所在段落写' },
  image: { label: '快速配图', icon: <PictureOutlined />, hint: '为当前段落生成插图' },
  review: { label: '审稿', icon: <AuditOutlined />, hint: '检查标题和全文，逐条给出建议' },
  format: { label: '智能排版', icon: <HolderOutlined />, hint: '预览选中段落或全文的排版' },
}
export type Skill = keyof typeof skills

export type AiChatInputHandle = {
  choose(skill: Skill): void
  clear(): void
  restore(text: string, skill?: Skill): void
}

const skillNode = Node.create({
  name: 'skill', group: 'inline', inline: true, atom: true, selectable: false,
  addAttributes: () => ({ skill: {} }),
  renderHTML: ({ node }) => ['span', skills[node.attrs.skill as Skill].label],
  addNodeView: () => ReactNodeViewRenderer(({ node }) => {
    const item = skills[node.attrs.skill as Skill]
    return <NodeViewWrapper as="span" className="oa-chat-skill" contentEditable={false}>{item.icon}{item.label}</NodeViewWrapper>
  }),
})

export const chatExtensions = [
  StarterKit.configure({
    blockquote: false, bold: false, bulletList: false, code: false, codeBlock: false,
    heading: false, horizontalRule: false, italic: false, link: false, listItem: false,
    listKeymap: false, orderedList: false, strike: false, underline: false, trailingNode: false,
  }),
  skillNode,
  Node.create({
    name: 'reference', group: 'inline', inline: true, atom: true, selectable: false,
    addAttributes: () => ({ project_id: {}, node_id: {}, label: {} }),
    renderHTML: ({ node }) => ['span', { class: 'oa-chat-reference' }, '@' + node.attrs.label],
  }),
]

export function plainContent(text: string, skill?: Skill) {
  const content: JSONContent[] = skill ? [{ type: 'skill', attrs: { skill } }] : []
  text.split(/\r\n?|\n/).forEach((line, i) => {
    if (i) content.push({ type: 'hardBreak' })
    if (line) content.push({ type: 'text', text: line })
  })
  return { type: 'doc', content: [{ type: 'paragraph', content }] }
}

export function chatText(doc: DocumentNode) {
  let skill: Skill | undefined
  const refs: Reference[] = []
  doc.descendants((node, _, parent, index) => {
    if (node.type.name === 'skill') skill = node.attrs.skill
    // 正在向下浏览时，不能把尚未选完的路径作为上级目录授权。
    if (node.type.name === 'reference' && !parent?.maybeChild(index + 1)?.text?.startsWith('/')) {
      refs.push(node.attrs as Reference)
    }
  })
  const text = doc.textBetween(0, doc.content.size, '\n', node => node.type.name === 'hardBreak' ? '\n' : '')
  return { text, skill, refs: refs.length ? refs : undefined }
}

export function referenceAt({ selection: { $from, empty }, doc }: EditorState) {
  if (!empty) return
  const text = $from.nodeBefore?.text ?? ''
  const at = text.lastIndexOf('@')
  if (at >= 0) return { from: $from.pos - text.length + at, query: text.slice(at + 1) }
  if (text.startsWith('/')) {
    const from = $from.pos - text.length - 1
    const ref = doc.nodeAt(from)
    if (ref?.type.name === 'reference') return { from, query: ref.attrs.label + text }
  }
}

export function slashAt({ selection: { $from, empty } }: EditorState) {
  if (!empty) return
  const prefix = $from.nodeBefore?.text ?? ''
  const index = prefix.lastIndexOf('/')
  if (index < 0 || /(?:\w+:|[\w-]+\.[a-z]+|\/\/)[^\s]*$/i.test(prefix.slice(0, index))) return
  return { from: $from.pos - prefix.length + index, query: prefix.slice(index + 1) }
}

export function insertSkill(editor: Editor, skill: Skill, from = editor.state.selection.from) {
  const { tr, schema } = editor.state
  const end = tr.selection.from
  tr.doc.descendants((node, pos) => {
    if (node.type.name === 'skill') tr.delete(pos, pos + 1)
  })
  const start = tr.mapping.map(from)
  tr.replaceWith(start, tr.mapping.map(end), schema.node('skill', { skill }))
  editor.view.dispatch(tr.setSelection(TextSelection.create(tr.doc, start + 1)))
}

type Menu = { from?: number; query: string }

export function AiChatInput({ ref, tid, busy, options, placeholder, onChange, onSubmit, onPasteFiles, attachments, children }: {
  ref?: Ref<AiChatInputHandle>
  tid: string
  busy: boolean
  options: Skill[]
  placeholder: string
  onChange: (text: string, skill?: Skill, refs?: Reference[]) => void
  onSubmit: () => void
  onPasteFiles: (files: File[]) => void
  attachments?: ReactNode
  children: ReactNode
}) {
  const [mention, setMention] = useState<{ from: number; query: string }>()
  const references = useReferenceChoices(tid, mention?.query)
  const [menu, setMenu] = useState<Menu>()
  const [active, setActive] = useState(0)
  const list = useRef<HTMLDivElement>(null)
  const editor = useEditor({
    extensions: chatExtensions,
    editorProps: { attributes: { role: 'textbox', 'aria-label': '给 AI 发消息', 'aria-multiline': 'true' } },
    onUpdate: ({ editor, transaction }) => {
      const { text, skill, refs } = chatText(editor.state.doc)
      onChange(text, skill, refs)
      const reference = referenceAt(editor.state)
      setMention(reference)
      const slash = !reference && slashAt(editor.state)
      const changed = transaction.before.content.findDiffStart(transaction.doc.content)
      setMenu(current => slash && (current?.from === slash.from || changed === slash.from) ? slash : undefined)
      setActive(0)
    },
    onSelectionUpdate: ({ editor, transaction }) => {
      if (transaction.docChanged) return
      setMention(current => current && referenceAt(editor.state))
      const slash = slashAt(editor.state)
      setMenu(current => current?.from === undefined ? current : slash?.from === current.from ? slash : undefined)
    },
  })
  const empty = useEditorState({ editor, selector: ({ editor }) => editor.isEmpty })
  const matches = options.filter(key => (skills[key].label + key).toLowerCase().includes(menu?.query.trim().toLowerCase() ?? ''))

  useEffect(() => { editor.setEditable(!busy, false) }, [busy, editor])
  useEffect(() => {
    list.current?.children[active]?.scrollIntoView({ block: 'nearest' })
  }, [active, menu, mention])

  function insertReference(value: Reference | string) {
    if (!mention) return
    editor.commands.insertContentAt({ from: mention.from, to: editor.state.selection.from },
      typeof value === 'string' ? { type: 'text', text: '@' + value } : { type: 'reference', attrs: value })
    editor.commands.focus()
  }

  function choose(skill: Skill) {
    insertSkill(editor, skill, menu?.from)
    setMenu(undefined)
    editor.commands.focus()
  }

  function restore(text: string, skill?: Skill) {
    editor.commands.setContent(plainContent(text, skill))
    editor.commands.setTextSelection(editor.state.doc.content.size - 1)
    setMenu(undefined)
  }

  useImperativeHandle(ref, () => ({ choose, clear: () => restore(''), restore }))

  return <div className="oa-chat-box" onBlur={e => {
    if (!e.currentTarget.contains(e.relatedTarget)) {
      setMenu(undefined)
      setMention(undefined)
    }
  }}>
    {mention && <div ref={list} className="oa-ai-slash-menu oa-skill-menu" role="listbox" aria-label="引用项目资料">
      <ReferenceChoices {...references} active={active} onActive={setActive} onSelect={insertReference} onOpen={insertReference} />
    </div>}
    {menu && <div ref={list} className="oa-ai-slash-menu oa-skill-menu" role="listbox" aria-label="AI 技能">
      {matches.map((key, i) => <button type="button" key={key} role="option" aria-selected={active === i}
        onMouseDown={e => e.preventDefault()} onMouseMove={() => setActive(i)} onClick={() => choose(key)}>
        {skills[key].icon}<span>{skills[key].label}<small>{skills[key].hint}</small></span>
      </button>)}
      {!matches.length && <span className="subtle">没有匹配的技能</span>}
    </div>}
    {attachments}
    <EditorContent editor={editor} className="oa-chat-input" data-placeholder={empty ? placeholder : ''}
      onPasteCapture={e => {
        e.preventDefault()
        e.stopPropagation()
        if (busy) return
        if (e.clipboardData.files.length) return onPasteFiles(Array.from(e.clipboardData.files))
        const text = e.clipboardData.getData('text/plain')
        if (text) editor.commands.insertContent(plainContent(text).content[0].content)
        setMenu(undefined)
        setMention(undefined)
      }}
      onKeyDownCapture={e => {
        if (busy || e.nativeEvent.isComposing || e.keyCode === 229 || editor.view.composing) {
          e.stopPropagation()
          return
        }
        if (mention && ['ArrowDown', 'ArrowUp', 'Escape', 'Enter'].includes(e.key)) {
          e.preventDefault()
          e.stopPropagation()
          const { choices } = references
          if (e.key === 'Escape') setMention(undefined)
          else if (e.key === 'Enter') { if (choices[active]) insertReference(choices[active]) }
          else if (choices.length) setActive((active + (e.key === 'ArrowDown' ? 1 : -1) + choices.length) % choices.length)
        } else if (menu && ['ArrowDown', 'ArrowUp', 'Escape', 'Enter'].includes(e.key)) {
          e.preventDefault()
          e.stopPropagation()
          if (e.key === 'Escape') setMenu(undefined)
          else if (e.key === 'Enter') { if (matches[active]) choose(matches[active]) }
          else if (matches.length) setActive((active + (e.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length)
        } else if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault()
          e.stopPropagation()
          onSubmit()
        }
      }} />
    <div className="oa-chat-actions" onMouseDown={e => {
      if (menu) e.preventDefault()
    }} onClickCapture={e => {
      if (menu && (e.target as Element).closest('[aria-label="发送"]')) e.stopPropagation()
    }}>
      <Button type="text" size="small" disabled={busy} onMouseDown={e => e.preventDefault()} onClick={() => {
        setMention(undefined)
        setMenu(menu ? undefined : { query: '' })
        setActive(0)
        editor.commands.focus()
      }}>/ 技能</Button>
      <Button type="text" size="small" disabled={busy} onMouseDown={e => e.preventDefault()}
        onClick={() => editor.chain().focus().insertContent({ type: 'text', text: '@' }).run()}>@ 资料</Button>
      {children}
    </div>
  </div>
}
