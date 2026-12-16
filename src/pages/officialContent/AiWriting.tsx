import { ArrowUpOutlined, PaperClipOutlined, ThunderboltFilled } from '@ant-design/icons'
import { Alert, Button, Image, Modal, Tooltip } from 'antd'
import { useEditorState, type Editor } from '@tiptap/react'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { ApiError, errorText, type ApiPath } from '../../lib/api'
import type { AICreditProgress, AIRequest, ChatRequest, ChatSettingsChange } from '../../lib/officialAi'
import { formatCredits } from '../../lib/workspaceCredits'
import { AiChatInput, skills, type AiChatInputHandle, type Skill } from './AiChatInput'
import { AiResults, ChatOutput } from './AiResults'
import { AiThinking } from './AiThinking'
import { insertSourceImages, writingInstruction } from './writingImages'
import { ComposeDialog, ImageAttachment } from './ComposeDialog'
import { totalPoints } from './aiChat'
import { styleCommand } from './articlePresets'
import { applyChatDelete, applyChatImageEdit, canDeleteText, chatContext, editCommand, skillResult } from './chatEditing'
import { chatImagePlan, isDirectImageRequest, type ImagePlan } from './imagePlan'
import { thumbnail } from './articleArt'
import { buildBrief, imageError, pendingImages, type SourceImage, type Turn } from './guidedCompose'
import { useObjectURL } from './CoverCrop'
import type { AiEditing } from './useAiEditing'

type Message = {
  user: string
  images: SourceImage[]
  action?: Skill
  reply?: string
  output?: string
  error?: string
  chatCredit?: AICreditProgress
  skillCredit?: AICreditProgress
  previousCharges?: AICreditProgress[]
  failed?: boolean
  editing?: boolean
}

function ChatPhoto({ image }: { image: SourceImage }) {
  const src = useObjectURL(image.file)
  return <Image src={src} alt={image.caption || image.file.name} width={48} height={48} />
}

function cost({ chatCredit, skillCredit, previousCharges = [] }: Message) {
  const chat = totalPoints(chatCredit)
  const skill = totalPoints(skillCredit, ...previousCharges)
  const total = totalPoints(chatCredit, skillCredit, ...previousCharges)
  if (total === undefined) return
  return chat && skill ? '对话 ' + formatCredits(chat) + ' 点 · 技能 ' + formatCredits(skill) + ' 点 · 合计 ' + formatCredits(total) + ' 点'
    : '本次消耗 ' + formatCredits(total) + ' 点'
}

export function AiWriting({ path, editor, ai, locked, platform, title, settings, onSettings, onCompose, onChatImage, locateTitle, caretPopupVisible }: {
  path: ApiPath; editor: Editor; ai: AiEditing; locked: boolean; platform: boolean; title: string
  settings: NonNullable<ChatRequest['settings']>
  onSettings: (result: ChatSettingsChange) => string
  onChatImage: (plan: ImagePlan) => void
  onCompose: (request: AIRequest, images: SourceImage[], onQuestion: (text: string) => void) => Promise<boolean>
  locateTitle: (from: number, to: number) => void; caretPopupVisible: boolean
}) {
  const [modal, modalHolder] = Modal.useModal()
  const input = useRef<AiChatInputHandle>(null)
  const thread = useRef<HTMLDivElement>(null)
  const follow = useRef(true)
  const [text, setText] = useState('')
  const [skill, setSkill] = useState<Skill>()
  const [messages, setMessages] = useState<Message[]>([])
  const [turns, setTurns] = useState<Turn[]>([])
  const [images, setImages] = useState<SourceImage[]>([])
  const pending = pendingImages(images, messages)
  const [vision, setVision] = useState(false)
  const [materials, setMaterials] = useState(false)
  const [error, setError] = useState('')
  const [preparing, setPreparing] = useState(false)
  const { empty, selected } = useEditorState({ editor, selector: ({ editor }) =>
    ({ empty: editor.isEmpty, selected: !editor.state.selection.empty }) })
  const running = ai.state?.status === 'running'
  const busy = locked || preparing || running || ai.chatting
  const compose = platform && empty
  const asking = compose && (!skill || skill === 'compose') && turns.length > 0
  const options = (Object.keys(skills) as Skill[]).filter(key =>
    (key !== 'image' || platform) && (key !== 'compose' || compose) && (key !== 'write' || !selected))
  const imageSkill = skill === 'continue' ? 'continue' : selected || skill === 'rewrite' ? 'rewrite' : 'write'
  const deleting = !skill && !empty && canDeleteText(text.trim())
  const needsText = skill !== 'image' && skill !== 'review' && skill !== 'format'
  const disabled = busy || (needsText && !text.trim() && !(skill === 'compose' && asking && vision && pending.length))

  useEffect(() => {
    const node = thread.current
    if (node && follow.current) node.scrollTop = node.scrollHeight
  }, [messages, turns, ai.state?.status, ai.state?.stage, ai.state?.output, ai.state?.illustrating])

  // Keep the visible outcome, including later confirmations, when a new task replaces the live result.
  const recordResult = useEffectEvent(() => {
    const state = ai.state
    if (!state || state.external || state.status === 'running') return
    const result = skillResult(state)
    const failed = state.status !== 'done'
    setMessages(items => items.map(item => item.editing ? { ...item, ...result, failed, reply: result.reply || item.reply } : item))
  })
  useEffect(() => { recordResult() }, [ai.state])

  function retry() {
    setMessages(items => items.map(item => {
      if (!item.editing || !item.skillCredit) return item
      return { ...item, previousCharges: [...item.previousCharges ?? [], item.skillCredit], skillCredit: undefined }
    }))
    ai.retry(title)
  }

  function clearPending() {
    const remaining = compose && turns.length ? images.filter(image => !pending.includes(image)) : []
    setImages(remaining)
    if (!remaining.length) setVision(false)
  }

  async function insertImages() {
    setError('')
    setPreparing(true)
    try {
      await insertSourceImages(editor, path, platform, pending)
      clearPending()
      editor.commands.focus()
    } catch (cause) { setError(errorText(cause)) }
    finally { setPreparing(false) }
  }

  async function submit(mode?: 'direct' | 'vision') {
    if (busy || (!mode && disabled)) return
    const direct = mode === 'direct'
    const byImage = mode === 'vision'
    const state = editor.state
    const manual = direct ? 'compose' : byImage ? imageSkill : skill
    const instruction = text.trim() || (byImage ? '请根据所附图片' + skills[imageSkill].label : '')
    const user = [manual && skills[manual].label, direct && '按现有资料写', instruction].filter(Boolean).join(' · ')
    const index = messages.length
    let sent = false
    const replacingLayout = !!ai.state?.layout
    function send() {
      follow.current = true
      setMessages(items => [...items, { user, images: pending }])
      clearPending()
      input.current?.clear()
      sent = true
    }
    function update(change: Partial<Message>) {
      setMessages(items => items.map((item, i) => i === index ? { ...item, ...change } :
        change.editing && item.editing ? { ...item, editing: false, reply: replacingLayout ? '排版未应用。' : item.reply } : item))
    }
    function restoreMaterials() {
      setImages(images)
      setVision(vision)
    }
    function restore(value: string, selectedSkill?: Skill) {
      restoreMaterials()
      update({ images: [] })
      input.current?.restore(value, selectedSkill)
    }
    function checkTarget() {
      if (editor.isDestroyed || !editor.isEditable || state.doc !== editor.state.doc) throw new ApiError('文章已修改，请重新发送。', 409)
    }
    async function previews(sources: SourceImage[]) {
      setPreparing(true)
      try {
        const result = await Promise.all(sources.map(item => thumbnail(item.file)))
        checkTarget()
        return result
      } catch (cause) {
        if (cause instanceof ApiError) throw cause
        throw new ApiError('无法读取图片，请换一张 JPG 或 PNG 图片。', 400)
      } finally { setPreparing(false) }
    }
    setError('')
    try {
      if (platform && !images.length && !asking && (!manual || manual === 'format')) {
        const local = styleCommand(state, instruction)
        if (local) {
          checkTarget()
          send()
          if (local.tr?.docChanged) editor.view.dispatch(local.tr)
          update({ reply: local.message })
          return
        }
      }
      let current = manual
      let requirement = instruction
      if (!current && platform && !images.length && isDirectImageRequest(instruction)) current = 'image'
      if (!current) {
        const history = messages.filter(item => !item.error && !item.failed && (item.reply || item.output)).map(item => ({
          user: item.user, reply: [item.action && skills[item.action].label, item.output, item.reply].filter(Boolean).join('\n'),
        }))
        const screenshots = deleting && pending.length ? await previews(pending) : undefined
        const prompt = !screenshots && pending.length ? instruction + '\n（本轮附有 ' + pending.length + ' 张图片，写作技能可以参考附图。用户要求新增原图时，提示点击「插入正文」。）' : instruction
        const result = await ai.chat({ operation: 'chat', title, settings, instruction: prompt, history, skills: options,
          can_delete_text: deleting, image_previews: screenshots,
          can_replace_image: !screenshots && images.length === 1 && !compose, ...chatContext(state) },
          chatCredit => update({ chatCredit }), send)
        checkTarget()
        if (result.type === 'delete_text') return update({ reply: applyChatDelete(editor, state, result) })
        if (result.type === 'image_edit') {
          if (result.mode !== 'replace') return update({ reply: applyChatImageEdit(editor, result) })
          setPreparing(true)
          try {
            await insertSourceImages(editor, path, platform, images, result.source)
            return update({ reply: '已用附件替换配图，图注保持原位。可撤销。' })
          } finally { setPreparing(false) }
        }
        if (result.type === 'settings') return update({ reply: onSettings(result) })
        if (result.type !== 'action') {
          if (result.type === 'clarify') restoreMaterials()
          return update({ reply: result.text })
        }
        current = result.skill
        requirement = result.instruction
        update({ action: current })
      }
      if (!options.includes(current)) throw new ApiError('当前无法使用这项技能，请重新选择。', 400)
      if (current === 'image') {
        if (!sent) send()
        const index = Math.min(state.selection.$from.index(0), state.doc.childCount - 1)
        const plan = chatImagePlan(state.doc, index, title, requirement, instruction)
        if (!plan) {
          input.current?.restore('', 'image')
          return update({ reply: '想画什么内容？请描述画面，或先写好要配图的段落。' })
        }
        onChatImage(plan)
        update({ reply: '已在正文插入占位图，生成完成后会自动替换。' })
        return
      }
      if (current !== 'compose') {
        const { request, target } = editCommand(state, current, requirement, title)
        const references = turns.length || byImage ? pending : images
        if (references.length && (current === 'write' || current === 'rewrite' || current === 'continue')) {
          const usePreviews = byImage || vision || !references.some(image => image.caption.trim())
          if (usePreviews && !byImage && !vision) {
            const confirmed = await modal.confirm({ centered: true, title: '参考图片写作？',
              content: '将把图片缩略图发给写作模型，可能增加点数消耗。', okText: '看图写作', cancelText: '取消' })
            if (!confirmed) {
              if (sent) {
                update({ reply: '已取消写作。' })
                restore(text, skill)
              }
              return
            }
          }
          if (usePreviews) request.image_previews = await previews(references)
          request.instruction = writingInstruction(requirement, references)
        }
        if (!sent) send()
        update({ editing: true })
        await ai.start(request, target)
        return
      }
      const brief = buildBrief(turns, requirement, images, direct)
      if (vision && images.length) brief.image_previews = await previews(images)
      if (!sent) send()
      update({ editing: true })
      let asked = false
      const ok = await onCompose(brief, images, question => {
        asked = true
        restoreMaterials()
        setTurns(items => [...items, { answer: requirement, question }])
        update({ reply: question })
      })
      if (!ok) restore(direct ? text : requirement, 'compose')
      if (ok && !asked) {
        setTurns([])
        setImages([])
        setVision(false)
      }
    } catch (cause) {
      if (!sent) return setError(errorText(cause))
      update({ error: errorText(cause) })
      restore(text, skill)
    }
  }

  return <aside className="oa-chat" aria-label="AI 对话">
    {modalHolder}
    <h2><ThunderboltFilled aria-hidden /> AI 助手</h2>
    <div className="oa-chat-thread" ref={thread} onScroll={({ currentTarget }) => {
      follow.current = currentTarget.scrollHeight - currentTarget.scrollTop - currentTarget.clientHeight < 48
    }}>
      {!messages.length && <div className="oa-chat-intro">
        <strong>{empty ? '今天想写点什么？' : '想怎么调整这篇文章？'}</strong>
        <p>{empty ? '可以先聊聊选题，也可以直接让我起草。' : platform ? '试试“根据正文写入摘要，生成横版封面，留言设为仅粉丝”。' : '可以润色正文、填写摘要、添加原文链接或设置留言权限。'}</p>
        <div className="oa-chat-skills">
          {([compose ? 'compose' : empty ? 'write' : 'rewrite', 'continue', 'review', 'format'] as Skill[]).map(key =>
            <Button key={key} disabled={busy} onClick={() => input.current?.choose(key)} icon={skills[key].icon}>{skills[key].label}</Button>)}
        </div>
      </div>}
      {messages.map((message, i) => {
        const live = message.editing && ai.state && !ai.state.external
        const charge = cost(message)
        return <div className="oa-brief-turn" key={i}>
          <div className="oa-chat-user">
            {message.images.length > 0 && <div className="oa-chat-photos">
              <Image.PreviewGroup>{message.images.map((image, i) => <ChatPhoto key={i} image={image} />)}</Image.PreviewGroup>
            </div>}
            <p>{message.user}</p>
          </div>
          {message.action && <strong>{skills[message.action].label}</strong>}
          {live ? <AiResults ai={ai} editor={editor} locked={locked || ai.chatting} caretPopupVisible={caretPopupVisible}
            title={title} locateTitle={locateTitle} onRetry={retry} /> : message.output && <ChatOutput text={message.output} />}
          {message.reply && (!live || ai.state?.request.guided && !ai.state.message) && <div className="oa-chat-output">{message.reply}</div>}
          {message.error && <Alert type="warning" title={message.error} />}
          {charge && <small className="subtle">{charge}</small>}
        </div>
      })}
      {ai.chatting && <AiThinking label="理解你的要求" credit={messages.at(-1)?.chatCredit} />}
    </div>
    {error && <Alert type="warning" title={error} />}
    {asking && <Button size="small" type="link" disabled={busy} onClick={() => void submit('direct')}>按现有资料写</Button>}
    <AiChatInput ref={input} busy={busy} options={options} onChange={(value, next) => {
      setText(value)
      setSkill(next)
      setError('')
    }} onSubmit={() => void submit()} placeholder={skill === 'image' ? '描述画面，留空按当前段落配图' : asking ? '补充资料，或按现有资料写' : '告诉我你想做什么…'}
      attachments={pending.length > 0 && <div className="oa-chat-attachments">
        <div className="oa-chat-photos">
          {pending.map((image, i) => <ImageAttachment key={i} image={image} index={i} disabled={busy}
            onOpen={() => setMaterials(true)} onRemove={() => {
              setImages(images.filter(item => item !== image))
              if (images.length === 1) setVision(false)
              setError('')
            }} />)}
        </div>
        {deleting && <small className="subtle">发送时会将截图缩略图交给对话模型定位原文，可能增加点数消耗。</small>}
        <div className="oa-chat-photo-actions">
          <Tooltip title="将缩略图发给写作模型，按输入要求生成文案">
            <Button type="link" size="small" disabled={busy} onClick={() => void submit('vision')}>看图{skills[imageSkill].label}</Button>
          </Tooltip>
          <Button size="small" type="text" disabled={busy} onClick={() => void insertImages()}>插入正文</Button>
        </div>
      </div>}
      onPasteFiles={files => {
        const issue = imageError(images, files)
        setError(issue)
        if (!issue) {
          setImages([...images, ...files.map(file => ({ file, caption: '', role: 'body' as const }))])
        }
      }}>
      <Tooltip title="添加图片"><Button type="text" size="small" aria-label="图片素材" disabled={busy}
        icon={<PaperClipOutlined />} onClick={() => setMaterials(true)} /></Tooltip>
      {ai.chatting || running && !ai.state?.external ? <Button size="small" onClick={ai.stop}>停止生成</Button> :
        <Button type="primary" shape="circle" aria-label="发送" icon={<ArrowUpOutlined />} disabled={!!disabled} onClick={() => void submit()} />}
    </AiChatInput>
    <small className="oa-chat-note">{platform ? '本地排版免费 · AI 按用量计点' : '按用量计点'} · Shift + Enter 换行</small>
    {materials && <ComposeDialog compose={compose} images={images} vision={vision} hasCover={settings.has_cover} onClose={() => setMaterials(false)}
      onChange={(next, see) => { setImages(next); setVision(see) }} />}
  </aside>
}
