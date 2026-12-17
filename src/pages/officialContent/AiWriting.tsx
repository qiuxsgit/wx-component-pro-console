import { ArrowUpOutlined, PaperClipOutlined, ThunderboltFilled } from '@ant-design/icons'
import { Alert, Button, Checkbox, Image, Modal, Tooltip } from 'antd'
import { useEditorState, type Editor } from '@tiptap/react'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { ApiError, errorText, type ApiPath } from '../../lib/api'
import { QuestionCard, type Answer } from '../../QuestionCard'
import type { EditorState } from '@tiptap/pm/state'
import { AccessPicker, mergeRefs, type Reference } from './ProjectReferences'
import { cancelQuestions, type AICreditProgress, type AIRequest, type ChatRequest, type ChatSettingsChange, type ProjectImage, type Questions } from '../../lib/officialAi'
import { formatCredits } from '../../lib/workspaceCredits'
import { AiChatInput, skills, type AiChatInputHandle, type Skill } from './AiChatInput'
import { AiResults, ChatOutput } from './AiResults'
import { AiThinking } from './AiThinking'
import { insertProjectImages, insertSourceImages, writingInstruction } from './writingImages'
import { ComposeDialog, ImageAttachment } from './ComposeDialog'
import { totalPoints } from './aiChat'
import { styleCommand } from './articlePresets'
import { applyChatDelete, applyChatImageEdit, canDeleteText, chatContext, editCommand, skillResult } from './chatEditing'
import { chatImagePlan, isDirectImageRequest, type ImagePlan } from './imagePlan'
import { thumbnail } from './articleArt'
import { buildBrief, imageError, pendingImages, type SourceImage, type Turn } from './guidedCompose'
import { useObjectURL } from './CoverCrop'
import type { AiEditing, ProjectContext } from './useAiEditing'

type Paused = {
  cover?: File | string
  group: Questions
  request: ChatRequest
  state: EditorState
  pending: SourceImage[]
  byImage: boolean
}

type Message = {
  scope: Reference[]
  reads?: string[]
  summaries?: string[]
  earlierChats?: AICreditProgress[]
  retryImages?: { doc: EditorState['doc']; picks: ProjectImage[] }
  user: string
  instruction: string
  modelReply?: string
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

function cost({ chatCredit, skillCredit, previousCharges = [], earlierChats = [] }: Message) {
  const chat = totalPoints(chatCredit, ...earlierChats)
  const skill = totalPoints(skillCredit, ...previousCharges)
  const total = totalPoints(chatCredit, skillCredit, ...earlierChats, ...previousCharges)
  if (total === undefined) return
  return chat && skill ? '对话 ' + formatCredits(chat) + ' 点 · 技能 ' + formatCredits(skill) + ' 点 · 合计 ' + formatCredits(total) + ' 点'
    : '本次消耗 ' + formatCredits(total) + ' 点'
}

export function AiWriting({ tid, article, path, editor, ai, locked, platform, title, settings, cover, onSettings, onCompose, onChatImage, locateTitle, caretPopupVisible }: {
  tid: string; article: string; path: ApiPath; editor: Editor; ai: AiEditing; locked: boolean; platform: boolean; title: string
  settings: NonNullable<ChatRequest['settings']>
  cover?: File | string
  onSettings: (result: ChatSettingsChange) => string
  onChatImage: (plan: ImagePlan) => void
  onCompose: (request: AIRequest, images: SourceImage[], onQuestion: (text: string) => void, project?: ProjectContext) => Promise<boolean>
  locateTitle: (from: number, to: number) => void; caretPopupVisible: boolean
}) {
  const [modal, modalHolder] = Modal.useModal()
  const input = useRef<AiChatInputHandle>(null)
  const thread = useRef<HTMLDivElement>(null)
  const follow = useRef(true)
  const [text, setText] = useState('')
  const [skill, setSkill] = useState<Skill>()
  const [messages, setMessages] = useState<Message[]>([])
  const [conversation, setConversation] = useState(() => crypto.randomUUID())
  const [refs, setRefs] = useState<Reference[]>([])
  const [tags, setTags] = useState<Reference[]>([])
  const [additions, setAdditions] = useState<Reference[]>([])
  const [paused, setPaused] = useState<Paused>()
  const upload = useRef<AbortController | null>(null)
  const revision = useRef<{ doc: EditorState['doc']; title: string; id: string } | undefined>(undefined)
  const task = useRef<string | undefined>(undefined)
  useEffect(() => () => {
    upload.current?.abort()
    // 关闭后不再恢复，网络中断时服务端会清理到期任务。
    if (task.current) void cancelQuestions(path, task.current).catch(() => {})
  }, [path])
  const [turns, setTurns] = useState<Turn[]>([])
  const [images, setImages] = useState<SourceImage[]>([])
  const pending = paused?.pending ?? pendingImages(images, messages)
  const [vision, setVision] = useState(false)
  const [materials, setMaterials] = useState(false)
  const [error, setError] = useState('')
  const [preparing, setPreparing] = useState(false)
  const { empty, selected } = useEditorState({ editor, selector: ({ editor }) =>
    ({ empty: editor.isEmpty, selected: !editor.state.selection.empty }) })
  const running = ai.state?.status === 'running'
  const working = locked || preparing || running || ai.chatting
  const busy = working || !!paused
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

  async function cancel(clear = false) {
    setPreparing(true)
    try {
      if (task.current) await cancelQuestions(path, task.current)
      task.current = undefined
      setPaused(undefined)
      setAdditions([])
      setError('')
      if (clear) {
        ai.reset()
        setRefs([])
        setMessages([])
        setTurns([])
        setImages([])
        setVision(false)
        setConversation(crypto.randomUUID())
        input.current?.clear()
      } else {
        clearPending()
        setMessages(items => items.map((item, i) => i === items.length - 1 ? { ...item, reply: '任务已取消。' } : item))
      }
    } catch (cause) { setError(errorText(cause)) }
    finally { setPreparing(false) }
  }

  async function placeOriginals(index: number, scope: Reference[], picks: ProjectImage[], doc = editor.state.doc) {
    const controller = new AbortController()
    upload.current = controller
    setPreparing(true)
    let issue = ''
    try {
      if (editor.state.doc !== doc) throw new ApiError('正文已修改，请重新选择插图位置。', 409)
      await insertProjectImages(editor, path, platform, tid, scope, picks, controller.signal)
    } catch (cause) {
      issue = errorText(cause)
    } finally {
      upload.current = null
      setPreparing(false)
    }
    setMessages(items => items.map((item, i) => i !== index ? item : {
      ...item, error: issue, retryImages: issue ? { picks, doc } : undefined,
    }))
  }

  async function submit(mode?: 'direct' | 'vision', answers?: Answer[]) {
    if (working || (!answers && !mode && disabled)) return
    const direct = mode === 'direct'
    const byImage = paused?.byImage ?? mode === 'vision'
    const state = paused?.state ?? editor.state
    const manual = paused?.request.assistant?.manual ?? (direct ? 'compose' : byImage ? imageSkill : skill)
    const instruction = paused?.request.instruction ?? text.trim()
    const user = [manual && skills[manual].label, direct && '按现有资料写', ...tags.map(tag => '@' + tag.label), instruction].filter(Boolean).join(' · ')
    const granting = paused?.group.questions[0].kind === 'access' && answers?.[0].selected?.[0] === 'allow'
    const scope = mergeRefs(refs, granting ? additions : tags)
    const index = messages.length - (paused ? 1 : 0)
    let sent = !!paused
    let resumed = false
    let picks: ProjectImage[] = []
    const replacingLayout = !!ai.state?.layout
    function send() {
      follow.current = true
      if (paused) {
        const previous = messages[index]
        if (previous.chatCredit) update({ earlierChats: [...previous.earlierChats ?? [], previous.chatCredit], chatCredit: undefined })
        return
      }
      setRefs(scope)
      setMessages(items => [...items, { user, instruction, images: pending, scope }])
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
      if (editor.isDestroyed || !editor.isEditable || state.doc !== editor.state.doc ||
        paused && (paused.request.title !== title || paused.request.assistant?.article !== article)) {
        throw new ApiError('文章已修改，请重新发送。', 409)
      }
      if (paused) {
        const sent = paused.request.settings
        if (sent?.digest !== settings.digest || sent?.content_source_url !== settings.content_source_url ||
          sent?.comments !== settings.comments || sent.has_cover !== settings.has_cover || cover !== paused.cover) {
          throw new ApiError('发布设置已修改，请重新发送。', 409)
        }
      }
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
      checkTarget()
      if (scope.length > 64) throw new ApiError('每段对话最多引用 64 项资料，请撤销部分引用。', 400)
      if (!paused && !scope.length && platform && !images.length && !asking && (!manual || manual === 'format')) {
        const local = styleCommand(state, instruction)
        if (local) {
          checkTarget()
          send()
          if (local.tr?.docChanged) editor.view.dispatch(local.tr)
          update({ reply: local.message })
          return
        }
      }
      let current = manual ?? (asking ? 'compose' : undefined)
      let requirement = instruction
      const fastImage = !paused && !scope.length && !current && platform && !images.length && isDirectImageRequest(instruction)
      let guided = direct
      if (fastImage) current = 'image'
      else if (paused || scope.length || !direct && !byImage && !asking) {
        const history = messages.filter(item => !item.error && !item.failed && (item.modelReply || item.output) &&
          item.scope.every(ref => refs.includes(ref))).map(item => ({
          user: item.instruction, reply: item.output || item.modelReply || '',
        }))
        const screenshots = !paused && deleting && pending.length ? await previews(pending) : undefined
        const ids = scope.map(({ project_id, node_id }) => ({ project_id, node_id }))
        if (revision.current?.doc !== state.doc || revision.current.title !== title) {
          revision.current = { doc: state.doc, title, id: crypto.randomUUID() }
        }
        const request: ChatRequest = paused ? {
          ...paused.request, assistant: { ...paused.request.assistant!, refs: ids, task_id: paused.group.task_id, answers },
        } : {
          operation: 'chat', title, settings, instruction, history, skills: manual ? [manual] : options,
          assistant: { conversation, article, revision: revision.current.id, manual, vision, refs: ids },
          attachment_count: !screenshots && pending.length || undefined, can_delete_text: deleting, image_previews: screenshots,
          can_replace_image: !screenshots && images.length === 1 && !compose, ...chatContext(state),
        }
        const reads = [...messages[index]?.reads ?? []]
        let snapshot = request
        const result = await ai.chat(request, chatCredit => update({ chatCredit }), original => {
          snapshot = original
          send()
        }, name => {
          reads.push(name)
          update({ reads: [...reads] })
        }).catch(cause => {
          if (manual && !paused && !scope.length && cause instanceof ApiError && cause.code === 503 && cause.message.includes('对话 Agent 暂未启用')) {
            return { type: 'action' as const, skill: manual, instruction, images: undefined, fallback: true }
          }
          throw cause
        })
        checkTarget()
        if (paused && answers) {
          resumed = true
          task.current = undefined
          const summary = paused.group.questions.map((question, i) => {
            const answer = answers[i]
            const choices = answer.selected?.map(id => question.options?.find(option => option.id === id)?.label)
            const value = question.kind === 'access' ? granting ? additions.map(ref => '@' + ref.label).join('、') : '仅使用现有资料'
              : [...choices ?? [], answer.text].filter(Boolean).join('、')
            return question.text + ' · ' + value
          })
          update({ scope, summaries: [...messages[index].summaries ?? [], ...summary] })
          setPaused(undefined)
          setAdditions([])
          setRefs(scope)
          clearPending()
        }
        if (result.type === 'questions') {
          task.current = result.task_id
          restoreMaterials()
          setPaused({ group: result, request: snapshot, state, pending, byImage, cover })
          return
        }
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
          return update({ reply: result.text, modelReply: result.text })
        }
        guided = !('fallback' in result)
        picks = result.images ?? []
        current = result.skill
        requirement = result.instruction
        update({ action: current })
      }
      if (!current || !(paused?.request.skills ?? options).includes(current)) throw new ApiError('当前无法使用这项技能，请重新选择。', 400)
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
      const project = scope.length ? { originals: !!picks.length } : undefined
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
        const ok = await ai.start(request, target, undefined, false, project)
        if (ok && picks.length) await placeOriginals(index, scope, picks)
        return
      }
      const brief = buildBrief(turns, requirement, images, guided)
      if (vision && images.length) brief.image_previews = await previews(images)
      if (!sent) send()
      update({ editing: true })
      let asked = false
      const ok = await onCompose(brief, images, question => {
        asked = true
        restoreMaterials()
        setTurns(items => [...items, { answer: requirement, question }])
        update({ reply: question, modelReply: question })
      }, project)
      if (!ok) restore(instruction, 'compose')
      if (ok && !asked) {
        if (picks.length) await placeOriginals(index, scope, picks)
        setTurns([])
        setImages([])
        setVision(false)
      }
    } catch (cause) {
      if (!sent || paused && !resumed) return setError(errorText(cause))
      update({ error: errorText(cause) })
      restore(instruction, manual)
    }
  }

  return <aside className="oa-chat" aria-label="AI 对话">
    {modalHolder}
    <h2><ThunderboltFilled aria-hidden /> AI 助手
      {!!messages.length && <Button type="text" size="small" disabled={working} onClick={() => void cancel(true)}>清空对话</Button>}
    </h2>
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
          {!!message.reads?.length && <details key={ai.chatting && i === messages.length - 1 ? 'reading' : 'read'}
            open={ai.chatting && i === messages.length - 1}>
            <summary>查阅资料 · {message.reads.length}</summary>
            {message.reads.map((name, j) => <div key={j}>{name}</div>)}
          </details>}
          {!!message.summaries?.length && <details><summary>问答记录 · {message.summaries.length}</summary>
            {message.summaries.map((summary, j) => <div key={j}>{summary}</div>)}
          </details>}
          {message.action && <strong>{skills[message.action].label}</strong>}
          {live ? <AiResults ai={ai} editor={editor} locked={locked || ai.chatting || !!paused} caretPopupVisible={caretPopupVisible}
            title={title} locateTitle={locateTitle} onRetry={retry} /> : message.output && <ChatOutput text={message.output} />}
          {message.reply && (!live || ai.state?.request.guided && !ai.state.message) && <div className="oa-chat-output">{message.reply}</div>}
          {message.error && <Alert type="warning" title={message.error} />}
          {message.retryImages && <Button size="small" disabled={busy} onClick={() => {
            const retry = message.retryImages!
            void placeOriginals(i, refs, retry.picks, retry.doc)
          }}>重试插入原图</Button>}
          {charge && <small className="subtle">{charge}</small>}
        </div>
      })}
      {paused && <QuestionCard key={paused.group.task_id} questions={paused.group.questions} busy={working}
        canAllow={mergeRefs(refs, additions).length > refs.length}
        access={<AccessPicker tid={tid} selected={additions} onChange={setAdditions} />}
        onSubmit={answers => void submit(undefined, answers)} onCancel={() => void cancel()} />}
      {ai.chatting && <AiThinking label="理解你的要求" credit={messages.at(-1)?.chatCredit} />}
    </div>
    {error && <Alert type="warning" title={error} />}
    {asking && <Button size="small" type="link" disabled={busy} onClick={() => void submit('direct')}>按现有资料写</Button>}
    {!!refs.length && <details className="oa-ref-list">
      <summary>本次对话已授权 {refs.length} 项资料</summary>
      {refs.map(item => <div key={item.project_id + '/' + item.node_id}>@{item.label}
        <Button type="link" size="small" aria-label={'撤销' + item.label} disabled={busy}
          onClick={() => setRefs(refs.filter(ref => ref !== item))}>撤销</Button></div>)}
    </details>}
    {!paused && (!!refs.length || !!tags.length) && <Checkbox disabled={busy} checked={vision}
      onChange={e => setVision(e.target.checked)}>{vision ? '发送缩略图识图，可能增加点数消耗' : '允许识图（关闭时仅参考文字）'}</Checkbox>}
    <AiChatInput key={conversation} tid={tid} ref={input} busy={busy} options={options} onChange={(value, next, selected) => {
      setTags(selected ?? [])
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
