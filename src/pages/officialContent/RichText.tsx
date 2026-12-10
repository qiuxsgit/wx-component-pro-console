import { AlignCenterOutlined, AlignLeftOutlined, AlignRightOutlined, BoldOutlined, ClearOutlined, FileImageOutlined, ItalicOutlined, LinkOutlined, OrderedListOutlined, RedoOutlined, UnderlineOutlined, UndoOutlined, UnorderedListOutlined } from '@ant-design/icons'
import Image from '@tiptap/extension-image'
import TextAlign from '@tiptap/extension-text-align'
import { EditorContent, Extension, useEditor, useEditorState, type Editor } from '@tiptap/react'
import { closeHistory } from '@tiptap/pm/history'
import type { Node } from '@tiptap/pm/model'
import StarterKit from '@tiptap/starter-kit'
import { Alert, Button, Input, Modal, Select, Tooltip } from 'antd'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { errorText, type ApiPath } from '../../lib/api'
import { safeExternalURL, sanitizedArticle, uploadContentFile, wechatImage } from '../../lib/officialContent'
import { AiSlashMenu, type SlashCommand } from './AiSlashMenu'
import type { AiAnchor } from './AiPopup'
import { aiHistoryPlugin, aiRewriteHighlightPlugin, continuationTarget, highlightAiRewrite, type AiTarget } from './aiEditor'
import { hasUnsupportedBody } from './draftEditing'

const InlineImage = Image.extend({
  addAttributes() {
    return { ...this.parent?.(), referrerpolicy: { default: 'no-referrer' } }
  },
})

function sanitizePastedBody(html: string) {
  const doc = new DOMParser().parseFromString(sanitizedArticle(html), 'text/html')
  doc.body.querySelectorAll('img').forEach(image => { if (!wechatImage(image.getAttribute('src') ?? undefined)) image.remove() })
  return doc.body.innerHTML
}

const AiEditing = Extension.create({ name: 'oaAiEditing', addProseMirrorPlugins: () => [aiHistoryPlugin(), aiRewriteHighlightPlugin()] })

export function RichText({ path, html, onChange, focused, disabled, locked, onEditor, toolbar, onContinue, rewriteTarget }: {
  path: ApiPath; html?: string; onChange: (value: string) => void
  focused: React.RefObject<HTMLDivElement | null>; disabled?: boolean; locked?: boolean
  onEditor: (editor: Editor | null) => void; toolbar?: ReactNode
  onContinue?: (target: AiTarget, anchor: AiAnchor) => void
  rewriteTarget?: AiTarget
}) {
  const [original] = useState(html ?? '')
  const originalDoc = useRef<Node | null>(null)
  const [tool, setTool] = useState<'link' | 'image'>()
  const [link, setLink] = useState('')
  const [file, setFile] = useState<File>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [slash, setSlash] = useState<{ doc: Node; position: number; block: number }>()
  const unsupported = hasUnsupportedBody(original)
  const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2, 3, 4, 5, 6] }, link: { openOnClick: false, defaultProtocol: 'https' } }),
      TextAlign.configure({ types: ['heading', 'paragraph'] }), InlineImage, AiEditing,
    ],
    content: sanitizedArticle(original),
    editable: !locked && !disabled && !unsupported,
    editorProps: {
      attributes: { 'aria-label': '正文', role: 'textbox', 'aria-multiline': 'true', class: 'oa-rich-body' },
      transformPastedHTML: sanitizePastedBody,
      handleKeyDown(view, event) {
        if (!view.editable || event.key !== '/' || event.isComposing || event.altKey || event.metaKey || event.ctrlKey) return false
        const { doc, selection } = view.state
        const { $from } = selection
        if (!selection.empty || $from.depth !== 1 || $from.parent.type.name !== 'paragraph') return false
        const prefix = $from.parent.textBetween(0, $from.parentOffset, '', '\uFFFC')
        if (prefix && !/\s$/.test(prefix)) return false
        setSlash({ doc, position: selection.from, block: $from.index(0) })
        return true
      },
    },
    onTransaction: ({ transaction }) => {
      if (transaction.docChanged && !originalDoc.current) originalDoc.current = transaction.before
    },
    onUpdate: ({ editor: current }) => onChange(originalDoc.current?.eq(current.state.doc) ? original : current.isEmpty ? '' : current.getHTML()),
  })
  useEffect(() => {
    editor?.setEditable(!locked && !disabled && !unsupported, false)
  }, [editor, locked, disabled, unsupported])
  useEffect(() => {
    if (editor && !editor.isDestroyed) editor.view.dispatch(highlightAiRewrite(editor.state, rewriteTarget))
  }, [editor, rewriteTarget])
  useEffect(() => {
    onEditor(disabled || unsupported ? null : editor)
    return () => onEditor(null)
  }, [editor, disabled, unsupported, onEditor])
  const selection = useEditorState({
    editor,
    selector: ({ editor: active }) => {
      if (!active) return null
      const heading = [1, 2, 3, 4, 5, 6].find(level => active.isActive('heading', { level })) ?? 0
      return {
        heading, count: Array.from(active.getText().trim()).length, bold: active.isActive('bold'),
        italic: active.isActive('italic'), underline: active.isActive('underline'), bullet: active.isActive('bulletList'),
        ordered: active.isActive('orderedList'), quote: active.isActive('blockquote'),
        undo: active.can().undo(), redo: active.can().redo(),
        align: (['left', 'center', 'right'] as const).find(textAlign => active.isActive({ textAlign })),
      }
    },
  })
  if (!editor) return null
  if (unsupported || disabled) return <div className="oa-readonly">
    <Alert type="info" showIcon title={disabled ? '此类微信内容请在微信公众平台编辑' : '原文含特殊排版或嵌入内容，正文仅供预览'} />
    <div className="oa-rich-body" dangerouslySetInnerHTML={{ __html: sanitizedArticle(original) }} />
  </div>

  function runSlash(command: SlashCommand | 'literal') {
    setSlash(undefined)
    if (!editor || !slash || locked || slash.doc !== editor.state.doc) return
    const { position, block, doc } = slash
    if (command === 'continue') {
      onContinue?.({ ...continuationTarget(doc, block), caret: position },
        () => editor.isDestroyed || editor.state.doc !== doc ? undefined : editor.view.coordsAtPos(position))
      return
    }
    if (command === 'literal') editor.view.dispatch(closeHistory(editor.state.tr.insertText('/', position)))
    else {
      const chain = editor.chain().setTextSelection(position).command(({ tr }) => { closeHistory(tr); return true })
      if (command === 'heading') chain.setHeading({ level: 2 }).run()
      else chain.toggleBlockquote().run()
    }
    editor.view.focus()
  }

  function button(label: string, icon: ReactNode, run: () => void, pressed?: boolean, inactive = false) {
    return <Tooltip title={label}><Button type="text" size="small" aria-label={label} aria-pressed={pressed} disabled={locked || inactive}
      icon={icon} onMouseDown={event => event.preventDefault()} onClick={run} /></Tooltip>
  }
  function open(next: 'link' | 'image') {
    setError('')
    setFile(undefined)
    setLink(next === 'link' ? String(editor?.getAttributes('link').href || '') : '')
    setTool(next)
  }
  async function applyTool() {
    if (!editor) return
    setError('')
    if (tool === 'link') {
      const href = safeExternalURL(link.trim())
      if (!href) { setError('请输入以 http:// 或 https:// 开头的链接。'); return }
      if (editor.state.selection.empty && !editor.isActive('link')) {
        editor.chain().focus().insertContent({ type: 'text', text: href, marks: [{ type: 'link', attrs: { href } }] }).run()
      } else editor.chain().focus().extendMarkRange('link').setLink({ href }).run()
      setTool(undefined)
      return
    }
    if (!file || !/^image\/(jpeg|png)$/.test(file.type) || file.size > 1024 * 1024) {
      setError('请选择不超过 1 MB 的 JPG 或 PNG 图片。')
      return
    }
    setBusy(true)
    try {
      const result = await uploadContentFile(path, file)
      const source = wechatImage(result.url)
      if (!source) { setError('微信未返回可用的正文图片地址。'); return }
      editor.chain().focus().setImage({ src: source, alt: '' }).run()
      setTool(undefined)
    } catch (cause) { setError(errorText(cause)) } finally { setBusy(false) }
  }

  return <div className="oa-rich-editor" ref={focused} tabIndex={-1}>
    <div className="oa-rich-toolbar" role="toolbar" aria-label="正文格式">
      {toolbar && <div>{toolbar}</div>}
      <div>{button('撤销', <UndoOutlined aria-hidden />, () => editor.chain().focus().undo().run(), undefined, !selection?.undo)}
        {button('重做', <RedoOutlined aria-hidden />, () => editor.chain().focus().redo().run(), undefined, !selection?.redo)}</div>
      <div><Select size="small" disabled={locked} aria-label="段落样式" value={selection?.heading ?? 0}
        options={[{ label: '正文', value: 0 }, ...[1, 2, 3, 4, 5, 6].map(level => ({ label: `标题 ${level}`, value: level }))]}
        onChange={value => { if (value === 0) editor.chain().focus().setParagraph().run()
          else editor.chain().focus().setHeading({ level: value as 1 | 2 | 3 | 4 | 5 | 6 }).run() }} />
        {button('粗体', <BoldOutlined aria-hidden />, () => editor.chain().focus().toggleBold().run(), selection?.bold)}
        {button('斜体', <ItalicOutlined aria-hidden />, () => editor.chain().focus().toggleItalic().run(), selection?.italic)}
        {button('下划线', <UnderlineOutlined aria-hidden />, () => editor.chain().focus().toggleUnderline().run(), selection?.underline)}</div>
      <div>{button('项目列表', <UnorderedListOutlined aria-hidden />, () => editor.chain().focus().toggleBulletList().run(), selection?.bullet)}
        {button('编号列表', <OrderedListOutlined aria-hidden />, () => editor.chain().focus().toggleOrderedList().run(), selection?.ordered)}
        {button('引用', <span className="oa-quote-icon">❝</span>, () => editor.chain().focus().toggleBlockquote().run(), selection?.quote)}</div>
      <div>{button('左对齐', <AlignLeftOutlined aria-hidden />, () => editor.chain().focus().setTextAlign('left').run(), selection?.align === 'left')}
        {button('居中', <AlignCenterOutlined aria-hidden />, () => editor.chain().focus().setTextAlign('center').run(), selection?.align === 'center')}
        {button('右对齐', <AlignRightOutlined aria-hidden />, () => editor.chain().focus().setTextAlign('right').run(), selection?.align === 'right')}</div>
      <div>{button('链接', <LinkOutlined aria-hidden />, () => open('link'))}{button('图片', <FileImageOutlined aria-hidden />, () => open('image'))}
        {button('清除格式', <ClearOutlined aria-hidden />, () => editor.chain().focus().unsetAllMarks().clearNodes().unsetTextAlign().run())}</div>
    </div>
    <EditorContent editor={editor} className="oa-prosemirror" />
    <div className="oa-word-count subtle">{selection?.count ?? 0} 字</div>
    <div className="oa-ai-slash-hint subtle">在正文新起一行输入 <kbd>/</kbd> 使用指令</div>
    {slash && !locked && slash.doc === editor.state.doc && <AiSlashMenu
      anchor={() => editor.view.coordsAtPos(slash.position)} canContinue={!!onContinue}
      onDismiss={() => setSlash(undefined)} onLiteral={() => runSlash('literal')} onCommand={runSlash} />}
    {tool && <Modal open centered title={tool === 'link' ? '插入链接' : '上传正文图片'} okText={tool === 'link' ? '插入链接' : '上传并插入'}
      cancelText="取消" confirmLoading={busy} onOk={() => void applyTool()} onCancel={() => { if (!busy) setTool(undefined) }}>
      <div className="oa-form">
        {tool === 'link' ? <label>链接地址<Input value={link} onChange={event => setLink(event.target.value)} onPressEnter={() => void applyTool()} /></label> :
          <label>图片文件<input type="file" accept="image/jpeg,image/png" onChange={event => setFile(event.target.files?.[0])} /></label>}
        <div className="oa-error-slot" aria-live="polite">{error && <Alert type="error" showIcon title={error} />}</div>
      </div>
    </Modal>}
  </div>
}
