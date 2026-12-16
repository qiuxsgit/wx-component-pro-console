import { AlignCenterOutlined, AlignLeftOutlined, AlignRightOutlined, BoldOutlined, ClearOutlined, FileImageOutlined, PictureOutlined, FontColorsOutlined, IdcardOutlined, ItalicOutlined, LinkOutlined, OrderedListOutlined, RedoOutlined, UnderlineOutlined, UndoOutlined, UnorderedListOutlined, WechatOutlined } from '@ant-design/icons'
import Image from '@tiptap/extension-image'
import { NodeSelection } from '@tiptap/pm/state'
import { previewArticle, readCard, type ArticleCard } from '../../lib/articleCards'
import { CardDialog } from './CardDialog'
import { articleCardNodes, canInsertCard } from './ArticleCardNode'
import TextAlign from '@tiptap/extension-text-align'
import { EditorContent, Extension, useEditor, useEditorState, type Editor } from '@tiptap/react'
import { closeHistory } from '@tiptap/pm/history'
import type { Node } from '@tiptap/pm/model'
import StarterKit from '@tiptap/starter-kit'
import { Alert, Button, ColorPicker, Input, Modal, Select, Space, Tooltip } from 'antd'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { errorText, type ApiPath } from '../../lib/api'
import { draftAssetURL, safeExternalURL, sanitizedArticle, uploadContentFile, uploadDraftAsset, wechatImage } from '../../lib/officialContent'
import { PresetToolbar } from './PresetToolbar'
import { styleTransaction } from './articlePresets'
import { AiSlashMenu, type SlashCommand } from './AiSlashMenu'
import { aiHistoryPlugin, aiRewriteHighlightPlugin, highlightAiRewrite, type AiTarget } from './aiEditor'
import { imageSlotPlugin } from './imageSlot'
import { hasUnsupportedBody } from './draftEditing'
import { blockKeys, BlockAppearance, TextAppearance, type ArticleAppearance, type FormatKey } from './articleTypography'

const InlineImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(), referrerpolicy: { default: 'no-referrer' },
      draftAsset: {
        default: null,
        parseHTML: element => element.getAttribute('data-draft-asset'),
        renderHTML: attributes => attributes.draftAsset ? { 'data-draft-asset': attributes.draftAsset } : {},
      },
    }
  },
})

function sanitizePastedBody(html: string, path?: ApiPath) {
  const doc = new DOMParser().parseFromString(sanitizedArticle(html, path), 'text/html')
  doc.body.querySelectorAll('img').forEach(image => {
    if (image.parentElement?.matches('a[data-miniprogram-appid]') && readCard(image.parentElement)?.kind === 'compact') return
    if (!(path && image.dataset.draftAsset && /^\d+$/.test(image.dataset.draftAsset)) &&
      !wechatImage(image.getAttribute('src') ?? undefined)) image.remove()
  })
  return doc.body.innerHTML
}

const AiEditing = Extension.create({ name: 'oaAiEditing', addProseMirrorPlugins: () => [aiHistoryPlugin(), aiRewriteHighlightPlugin(), imageSlotPlugin()] })

export function RichText({ heading, path, workspaceID, platform = false, html, onChange, focused, disabled, locked, onEditor, onContinue, onQuickImage, rewriteTarget, onGenerateImage }: {
  workspaceID: string
  heading: ReactNode; path: ApiPath; platform?: boolean; html?: string; onChange: (value: string) => void
  focused: React.RefObject<HTMLDivElement | null>; disabled?: boolean; locked?: boolean
  onEditor: (editor: Editor | null) => void
  onContinue?: () => void
  onQuickImage?: () => void
  rewriteTarget?: AiTarget
  onGenerateImage?: () => void
}) {
  const [original] = useState(html ?? '')
  const [dialog, setDialog] = useState<'profile' | 'mini'>()
  const originalDoc = useRef<Node | null>(null)
  const [tool, setTool] = useState<'link' | 'image' | 'style'>()
  const [appearance, setAppearance] = useState<ArticleAppearance>({})
  const [link, setLink] = useState('')
  const [file, setFile] = useState<File>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [slash, setSlash] = useState<{ doc: Node; position: number }>()
  const unsupported = hasUnsupportedBody(original, platform)
  const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2, 3, 4, 5, 6] }, link: { openOnClick: false, defaultProtocol: 'https' },
        trailingNode: { notAfter: ['articleCard'] } }),
      TextAlign.configure({ types: ['heading', 'paragraph'] }), InlineImage, AiEditing, ...(platform ? [BlockAppearance, TextAppearance] : []),
      ...articleCardNodes.map(node => node.configure({ path: platform ? path : undefined })),
    ],
    content: sanitizedArticle(original, platform ? path : undefined),
    editable: !locked && !disabled && !unsupported,
    editorProps: {
      attributes: { 'aria-label': '正文', role: 'textbox', 'aria-multiline': 'true', class: 'oa-rich-body' },
      scrollThreshold: { top: platform ? 96 : 64, bottom: 12, left: 0, right: 0 },
      scrollMargin: { top: platform ? 106 : 80, bottom: 32, left: 0, right: 0 },
      transformPastedHTML: markup => sanitizePastedBody(markup, platform ? path : undefined),
      handleClickOn(view, _pos, node, nodePos) {
        if (!node.attrs.card || !view.editable) return false
        view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, nodePos)))
        view.focus()
        return true
      },
      handleKeyDown(view, event) {
        if (!view.editable || event.key !== '/' || event.isComposing || event.altKey || event.metaKey || event.ctrlKey) return false
        const { doc, selection } = view.state
        const { $from } = selection
        if (!selection.empty || $from.depth !== 1 || $from.parent.type.name !== 'paragraph') return false
        const prefix = $from.parent.textBetween(0, $from.parentOffset, '', '\uFFFC')
        if (prefix && !/\s$/.test(prefix)) return false
        setSlash({ doc, position: selection.from })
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
      const selected = active.state.selection
      return {
        card: selected instanceof NodeSelection ? selected.node.attrs.card as ArticleCard | undefined : undefined,
        allowMini: canInsertCard(active.state, false), allowProfile: canInsertCard(active.state, true),
        heading, count: Array.from(active.getText().trim()).length, bold: active.isActive('bold'),
        italic: active.isActive('italic'), underline: active.isActive('underline'), bullet: active.isActive('bulletList'),
        ordered: active.isActive('orderedList'), quote: active.isActive('blockquote'),
        undo: active.can().undo(), redo: active.can().redo(),
        align: (['left', 'center', 'right'] as const).find(textAlign => active.isActive({ textAlign })),
      }
    },
  })
  if (!editor) return null
  if (unsupported || disabled) return <div className="oa-document oa-readonly">
    {heading}
    <Alert type="info" showIcon title={disabled ? '此类微信内容请在微信公众平台编辑' : '原文含特殊排版或嵌入内容，正文仅供预览'} />
    <div className="oa-rich-body" dangerouslySetInnerHTML={{ __html: previewArticle(original, platform ? path : undefined) }} />
  </div>

  function runSlash(command: SlashCommand | 'literal') {
    setSlash(undefined)
    if (!editor || !slash || locked || slash.doc !== editor.state.doc) return
    const { position } = slash
    if (command === 'image') {
      onQuickImage?.()
      return
    }
    if (command === 'continue') {
      onContinue?.()
      return
    }
    if (platform && command === 'quote') editor.view.dispatch(styleTransaction(editor.state, { preset: 'blockquote' }))
    else if (command === 'literal') editor.view.dispatch(closeHistory(editor.state.tr.insertText('/', position)))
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
  function openAppearance() {
    if (!editor) return
    const block = editor.isActive('heading') ? editor.getAttributes('heading') : editor.getAttributes('paragraph')
    const text = editor.getAttributes('oaTextAppearance')
    setAppearance({
      fontFamily: text.fontFamily ?? block.fontFamily, fontSize: text.fontSize ?? block.fontSize, color: text.color ?? block.color,
      lineHeight: block.lineHeight, spacing: block.spacing, width: editor.getAttributes('image').width,
    })
    setTool('style')
  }
  function appearanceField(key: FormatKey, label: string, values: string[]) {
    return <label>{label}<Select value={appearance[key] ?? ''} aria-label={label}
      options={[{ label: '默认', value: '' }, ...values.map(value => ({ label: value, value }))]}
      onChange={value => setAppearance(previous => ({ ...previous, [key]: value || null }))} /></label>
  }
  async function applyTool() {
    if (!editor) return
    setError('')
    if (tool === 'style') {
      const { color, fontFamily, fontSize, lineHeight, spacing, width } = appearance
      const chain = editor.chain().focus()
      if (editor.isActive('image')) chain.updateAttributes('image', { width })
      else {
        if (!editor.state.selection.empty) chain.setMark('oaTextAppearance', { color, fontFamily, fontSize })
        const style = editor.state.selection.empty ? { color, fontFamily, fontSize, lineHeight, spacing } : { lineHeight, spacing }
        chain.updateAttributes('paragraph', style).updateAttributes('heading', style)
      }
      chain.run()
      setTool(undefined)
      return
    }
    if (tool === 'link') {
      const href = safeExternalURL(link.trim())
      if (!href) { setError('请输入以 http:// 或 https:// 开头的链接。'); return }
      if (editor.state.selection.empty && !editor.isActive('link')) {
        editor.chain().focus().insertContent({ type: 'text', text: href, marks: [{ type: 'link', attrs: { href } }] }).run()
      } else editor.chain().focus().extendMarkRange('link').setLink({ href }).run()
      setTool(undefined)
      return
    }
    const limit = platform ? 10 : 1
    if (!file || !/^image\/(jpeg|png)$/.test(file.type) || file.size > limit * 1024 * 1024) {
      setError(`请选择不超过 ${limit} MB 的 JPG 或 PNG 图片。`)
      return
    }
    setBusy(true)
    try {
      if (platform) {
        const { id } = await uploadDraftAsset(path, file)
        editor.chain().focus().insertContent({ type: 'image', attrs: { src: draftAssetURL(path, id), draftAsset: id, alt: '' } }).run()
      } else {
        const result = await uploadContentFile(path, file)
        const source = wechatImage(result.url)
        if (!source) { setError('微信未返回可用的正文图片地址。'); return }
        editor.chain().focus().setImage({ src: source, alt: '' }).run()
      }
      setTool(undefined)
    } catch (cause) { setError(errorText(cause)) } finally { setBusy(false) }
  }

  return <div className="oa-rich-editor" ref={focused} tabIndex={-1}>
    <div className="oa-rich-toolbar" role="toolbar" aria-label="正文格式">
      <div className="oa-tool-row">
        <div>{button('撤销', <UndoOutlined aria-hidden />, () => editor.chain().focus().undo().run(), undefined, !selection?.undo)}
          {button('重做', <RedoOutlined aria-hidden />, () => editor.chain().focus().redo().run(), undefined, !selection?.redo)}</div>
        <div><Select variant="borderless" size="small" disabled={locked} aria-label="段落样式" value={selection?.heading ?? 0}
          options={[{ label: '正文', value: 0 }, ...[1, 2, 3, 4, 5, 6].map(level => ({ label: `标题 ${level}`, value: level }))]}
          onChange={value => { if (value === 0) editor.chain().focus().setParagraph().run()
            else editor.chain().focus().setHeading({ level: value as 1 | 2 | 3 | 4 | 5 | 6 }).run() }} />
          {button('粗体', <BoldOutlined aria-hidden />, () => editor.chain().focus().toggleBold().run(), selection?.bold)}
          {button('斜体', <ItalicOutlined aria-hidden />, () => editor.chain().focus().toggleItalic().run(), selection?.italic)}
          {button('下划线', <UnderlineOutlined aria-hidden />, () => editor.chain().focus().toggleUnderline().run(), selection?.underline)}</div>
        <div>{button('项目列表', <UnorderedListOutlined aria-hidden />, () => editor.chain().focus().toggleBulletList().run(), selection?.bullet)}
          {button('编号列表', <OrderedListOutlined aria-hidden />, () => editor.chain().focus().toggleOrderedList().run(), selection?.ordered)}
          {!platform && button('引用', <span className="oa-quote-icon">❝</span>, () => editor.chain().focus().toggleBlockquote().run(), selection?.quote)}</div>
        <div>{button('左对齐', <AlignLeftOutlined aria-hidden />, () => editor.chain().focus().setTextAlign('left').run(), selection?.align === 'left')}
          {button('居中', <AlignCenterOutlined aria-hidden />, () => editor.chain().focus().setTextAlign('center').run(), selection?.align === 'center')}
          {button('右对齐', <AlignRightOutlined aria-hidden />, () => editor.chain().focus().setTextAlign('right').run(), selection?.align === 'right')}
          {platform && button('正文样式', <FontColorsOutlined aria-hidden />, openAppearance)}</div>
        <div>{button('链接', <LinkOutlined aria-hidden />, () => open('link'))}{button('图片', <FileImageOutlined aria-hidden />, () => open('image'))}
          {button('小程序', <WechatOutlined aria-hidden />, () => setDialog('mini'), undefined, !selection?.allowMini)}
          {button('公众号', <IdcardOutlined aria-hidden />, () => setDialog('profile'), undefined, !selection?.allowProfile)}
          {onQuickImage && button('快速配图', <PictureOutlined aria-hidden />, onQuickImage)}
          {button('清除格式', <ClearOutlined aria-hidden />, () => {
            const chain = editor.chain().focus().unsetAllMarks().clearNodes().unsetTextAlign()
            if (platform) chain.resetAttributes('paragraph', [...blockKeys, 'preset', 'accent'])
              .resetAttributes('heading', [...blockKeys, 'preset', 'accent']).resetAttributes('image', 'width')
            chain.run()
          })}</div>
      </div>
      {platform && <PresetToolbar editor={editor} locked={locked} />}
      {selection?.card && !locked && <div className="oa-card-actions">
        <span>{selection.card.kind === 'profile' ? '公众号名片' : '小程序'} · {selection.card.name}</span>
        <Button type="link" size="small" onClick={() => setDialog(selection.card?.kind === 'profile' ? 'profile' : 'mini')}>编辑</Button>
        <Button type="text" danger size="small" onClick={() => editor.chain().focus().deleteSelection().run()}>删除</Button>
      </div>}
    </div>
    {dialog && <CardDialog editor={editor} workspaceID={workspaceID} profile={dialog === 'profile'} path={path} platform={platform}
      onClose={() => { setDialog(undefined); editor.commands.focus() }} />}
    <div className="oa-document">
      {heading}
      <EditorContent editor={editor} className="oa-prosemirror" />
    </div>
    <div className="oa-document-footer">
      <span className="oa-ai-slash-hint">{!locked && <>在正文行首输入 <kbd>/</kbd> 使用指令</>}</span>
      <span>{selection?.count ?? 0} 字</span>
    </div>
    {slash && !locked && slash.doc === editor.state.doc && <AiSlashMenu
      anchor={() => editor.view.coordsAtPos(slash.position)} canContinue={!!onContinue} canImage={!!onQuickImage}
      onDismiss={() => setSlash(undefined)} onLiteral={() => runSlash('literal')} onCommand={runSlash} />}
    {tool && <Modal open centered title={tool === 'style' ? '正文样式' : tool === 'link' ? '插入链接' : '上传正文图片'}
      okText={tool === 'style' ? '应用样式' : tool === 'link' ? '插入链接' : '上传并插入'}
      cancelText="取消" confirmLoading={busy} onOk={() => void applyTool()} onCancel={() => { if (!busy) setTool(undefined) }}>
      <div className="oa-form">
        {tool === 'style' ? editor.isActive('image') ? appearanceField('width', '图片宽度', ['100%', '80%', '60%', '40%']) : <>
          <label>字体<Select aria-label="字体" value={appearance.fontFamily ?? ''}
            options={[{ value: '', label: '默认' }, { value: 'serif', label: '衬线体' }, { value: 'sans-serif', label: '无衬线体' },
              { value: 'KaiTi', label: '楷体' }, { value: 'monospace', label: '等宽体' }]}
            onChange={fontFamily => setAppearance(previous => ({ ...previous, fontFamily: fontFamily || null }))} /></label>
          {appearanceField('fontSize', '字号', ['12px', '14px', '15px', '16px', '17px', '18px', '20px', '24px'])}
          <div><div>文字颜色</div><Space>
            <ColorPicker value={appearance.color ?? '#202124'} onChange={color => setAppearance(previous => ({ ...previous, color: color.toHexString() }))} />
            <Button size="small" onClick={() => setAppearance(previous => ({ ...previous, color: null }))}>恢复默认颜色</Button>
          </Space></div>
          {appearanceField('lineHeight', '行距', ['1.25', '1.5', '1.75', '1.78', '1.85', '2'])}
          {appearanceField('spacing', '段距', ['0px', '8px', '12px', '16px', '24px'])}
        </> : tool === 'link' ? <label>链接地址<Input value={link} onChange={event => setLink(event.target.value)} onPressEnter={() => void applyTool()} /></label> :
          <>
            <label>图片文件<input type="file" accept="image/jpeg,image/png" onChange={event => setFile(event.target.files?.[0])} /></label>
            {platform && <div>{onGenerateImage ? <Button type="link" disabled={busy} onClick={() => { setTool(undefined); onGenerateImage() }}>历史配图</Button> :
              <span className="subtle">保存本篇草稿后可查看历史配图</span>}</div>}
          </>}
        <div className="oa-error-slot" aria-live="polite">{error && <Alert type="error" showIcon title={error} />}</div>
      </div>
    </Modal>}
  </div>
}
