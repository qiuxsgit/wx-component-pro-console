import { CloseOutlined, EyeOutlined, PlusOutlined, SaveOutlined, SendOutlined, UploadOutlined } from '@ant-design/icons'
import { Alert, Button, Input, Modal, Radio, Space } from 'antd'
import type { Editor } from '@tiptap/react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { api, ApiError, errorText, imageApi, type ApiPath } from '../../lib/api'
import type { AIOperation, AIRequest } from '../../lib/officialAi'
import { authorizerPath, type WeChatAccount, type WorkspaceDetail } from '../../lib/model'
import { commentLabels, commentSetting, contentPath, dateText, draftAssetURL, draftEditorPath, notifyContent, platformDraftEditorPath, platformDraftPath, previewCover, safeExternalURL, uploadContentFile, uploadDraftAsset, type Article, type Capabilities, type CommentSetting, type Draft, type PlatformDraft, type PublishJob } from '../../lib/officialContent'
import { useRequest } from '../../lib/useRequest'
import { Loading, RequestError, WeChatAccountHeading } from '../../ui'
import { WorkspaceCredits } from '../../WorkspaceCredits'
import { notifyWorkspaceCredits } from '../../lib/workspaceCredits'
import { ArticleCard, ArticlePreview, ExternalLink } from './ArticleDetail'
import { ComposeDialog } from './ComposeDialog'
import { AiResults } from './AiResults'
import { AiPopup } from './AiPopup'
import { AiThinking } from './AiThinking'
import { AiToolbar, AiWriting, type AiPrompt } from './AiWriting'
import { aiTarget, selectedAiText } from './aiEditor'
import { ConfirmAction } from './ContentActions'
import { contentDetail } from './ContentList'
import { useObjectURL } from './CoverCrop'
import { CoverPicker } from './CoverPicker'
import { ImageGeneration } from './ImageGeneration'
import type { ImagePurpose } from './imageJob'
import { editFields, platformArticleInput, platformDraftState, stageArticle, targetDraftSave, type DraftEntry } from './draftEditing'
import { CopyDraftDialog, WechatDraftStatus } from './PlatformDrafts'
import { RichText } from './RichText'
import { aiStageLabel } from './thinkingLine'
import { useAiEditing } from './useAiEditing'
import './content.css'

export function OfficialDraftEditor({ workspace, appid }: { workspace: WorkspaceDetail; appid: string }) {
  const [search] = useSearchParams()
  const location = useLocation()
  const mediaID = search.get('media_id') ?? undefined
  const draftID = search.get('draft_id') ?? undefined
  const platform = !!draftID || !mediaID
  const path = contentPath(workspace.tenant_id, appid)
  const canManage = workspace.permissions.includes('oa.content.manage')
  const [account, retryAccount] = useRequest<WeChatAccount>(authorizerPath(workspace.tenant_id, appid))
  const official = account.status === 'success' && account.data.account_type === 1
  const [caps, retryCaps] = useRequest<Capabilities>(official ? `${path}/capabilities` : null)
  const available = caps.status === 'success' && caps.data.draft.available
  const draftPath = platform ? official && draftID ? platformDraftPath(path, draftID) : null :
    available && mediaID ? contentDetail(path, 'drafts', mediaID) : null
  const [draft, retryDraft] = useRequest<Draft | PlatformDraft>(draftPath, { keepData: true })

  const back = <Button href={`${path}?view=drafts`}>返回草稿箱</Button>
  const gate = (child: React.ReactNode) => <main className="oa-editor-gate">{child}{back}</main>
  if (!canManage && !draftID) return gate(<Alert type="warning" showIcon title="你没有编辑公众号草稿的权限" />)
  if (account.status === 'error') return gate(<RequestError error={account.error} retry={retryAccount} />)
  if (account.status === 'success' && account.data.account_type !== 1) return gate(<Alert type="warning" showIcon title="此微信账号不支持图文草稿" />)
  if (!platform && caps.status === 'error') return gate(<RequestError error={caps.error} retry={retryCaps} />)
  if (!platform && caps.status === 'success' && !available) return gate(<Alert type="warning" showIcon title="公众号草稿权限不可用" description="请检查微信权限集或重新授权。" />)
  if (account.status !== 'success' || !platform && caps.status !== 'success' || draftPath && draft.status === 'loading') return <Loading />
  if (draftPath && draft.status === 'error') return gate(<RequestError error={draft.error} retry={retryDraft} />)
  const initialDraft = draftPath && draft.status === 'success' ? draft.data : undefined
  if (!platform && initialDraft && 'platform_draft_id' in initialDraft && initialDraft.platform_draft_id) {
    return gate(<Button type="primary" href={platformDraftEditorPath(path, initialDraft.platform_draft_id)}>打开平台稿</Button>)
  }
  const capabilities = caps.status === 'success' ? caps.data : undefined
  return <DraftWorkspace key={`${path}/${draftID ?? mediaID ?? 'new'}`} path={path} workspace={workspace} account={account.data} initialDraft={initialDraft}
    initialIndex={typeof location.state?.activeIndex === 'number' ? location.state.activeIndex : 0} platform={platform}
    canManage={canManage} canPush={available} canAI={canManage && !!capabilities?.ai?.available}
    canPublish={!!capabilities?.publish.available && workspace.permissions.includes('oa.publish')} />
}

type Exit = 'close' | 'reload'
type Next = number | 'add' | Exit
type InvalidField = 'title' | 'body' | 'cover' | 'source'

const blank = (): DraftEntry => ({ article: {} })
const entriesFrom = (draft?: Draft | PlatformDraft) => draft?.articles?.length ? draft.articles.map(article => ({ article })) : [blank()]

function DraftWorkspace({ path, workspace, initialDraft, initialIndex, account, platform, canManage, canPush, canPublish, canAI }: {
  path: ApiPath; workspace: WorkspaceDetail; initialDraft?: Draft | PlatformDraft; initialIndex: number; account: WeChatAccount
  platform: boolean; canManage: boolean; canPush: boolean; canPublish: boolean; canAI: boolean
}) {
  const [base, setBase] = useState(initialDraft)
  const [entries, setEntries] = useState<DraftEntry[]>(() => entriesFrom(initialDraft))
  const [index, setIndex] = useState(() => Math.max(0, Math.min(initialIndex, entriesFrom(initialDraft).length - 1)))
  const [entry, setEntry] = useState<DraftEntry>(() => entriesFrom(initialDraft)[index])
  const [generation, setGeneration] = useState(0)
  const [pending, setPending] = useState<Next>()
  const [removeIndex, setRemoveIndex] = useState<number>()
  const [preview, setPreview] = useState<{ html?: string }>()
  const [publish, setPublish] = useState(false)
  const [push, setPush] = useState(false)
  const [resolve, setResolve] = useState(false)
  const [resolvedMediaID, setResolvedMediaID] = useState('')
  const [copy, setCopy] = useState(false)
  const [pushing, setPushing] = useState(false)
  const [imagePurpose, setImagePurpose] = useState<ImagePurpose>()
  const [generatedCover, setGeneratedCover] = useState<File>()
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState('')
  const [failure, setFailure] = useState('')
  const [refreshRequired, setRefreshRequired] = useState(false)
  const [fieldError, setFieldError] = useState<{ field: InvalidField; message: string }>()
  const [editor, setEditor] = useState<Editor | null>(null)
  const [aiPrompt, setAiPrompt] = useState<AiPrompt>()
  const [aiTab, setAiTab] = useState<string>()
  const [caretPopupVisible, setCaretPopupVisible] = useState(false)
  const title = useRef<HTMLInputElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const coverField = useRef<HTMLDivElement>(null)
  const source = useRef<React.ComponentRef<typeof Input.TextArea>>(null)
  const composeSeed = useRef<{ title?: string; digest?: string }>(undefined)
  const navigate = useNavigate()
  const currentDirty = entry.cover !== entries[index].cover || Object.keys(editFields(entry.article, entries[index].article)).length > 0
  const groupDirty = entries.length !== (base?.articles.length ?? 1) || entries.some((item, i) =>
    item.cover || Object.keys(editFields(item.article, base?.articles[i])).length > 0)
  const dirty = currentDirty || groupDirty
  const currentHasChanges = !!entry.cover || Object.keys(editFields(entry.article, base?.articles[index])).length > 0
  const platformDraft = base && 'id' in base ? base : undefined
  const { pushed, locked } = platformDraftState(platformDraft)
  const wechatState = platformDraft?.wechat_state
  const pushPending = ['pending', 'unknown', 'pushing'].includes(wechatState ?? '')
  const needsPushReview = ['pending', 'unknown'].includes(wechatState ?? '')
  const needsRepush = ['partial', 'conflict', 'missing', 'failed'].includes(wechatState ?? '')
  const unsupportedArticle = !!entry.article.article_type && entry.article.article_type !== 'news'
  const readOnly = !canManage || locked || unsupportedArticle
  const aiLocked = saving || pushing || readOnly || refreshRequired || !canAI
  const canGenerateImage = !!platformDraft && !!entry.article.id && !readOnly && !saving && !pushing
  const ai = useAiEditing({ path, editor, locked: aiLocked, platform, onCreditActivity: activity => notifyWorkspaceCredits(workspace.tenant_id, activity),
    onImageRequest: request => {
      if (!platformDraft || !entry.article.id || request.after_paragraph < 1) return
      setEntry(previous => ({ ...previous, article: { ...previous.article, image_hint: request.prompt } }))
      setImagePurpose('body')
    },
    onCompose: metadata => {
      setAiPrompt(undefined)
      setEntry(previous => {
        const seed = composeSeed.current
        if (!seed) return previous
        const article = { ...previous.article }
        if (!seed.title?.trim() && seed.title === article.title && metadata.title.trim()) article.title = Array.from(metadata.title.trim()).slice(0, 32).join('')
        if (!seed.digest?.trim() && seed.digest === article.digest && metadata.digest.trim()) article.digest = Array.from(metadata.digest.trim()).slice(0, 128).join('')
        if (metadata.image_hint.trim() && !metadata.image_request) article.image_hint = metadata.image_hint.trim()
        return { ...previous, article }
      })
    },
  })
  const aiState = ai.state
  const caretTarget = aiState?.status === 'running' && !aiState.request.selection &&
    (aiState.request.operation === 'write' || aiState.request.operation === 'continue' || aiState.request.operation === 'compose') ? aiState.target : undefined
  const outputPosition = aiState?.outputPosition
  const thinkingAnchor = useCallback(() => {
    if (!editor || !caretTarget || editor.isDestroyed) return
    const state = editor.state
    if (outputPosition === undefined && state.doc !== caretTarget.doc) return
    const position = outputPosition ?? caretTarget.caret ?? caretTarget.to
    const view = editor.view
    const caret = view.coordsAtPos(position)
    const bounds = body.current?.closest('.oa-editor-body')?.getBoundingClientRect()
    if (bounds && (caret.bottom < Math.max(0, bounds.top) || caret.top > Math.min(window.innerHeight, bounds.bottom) ||
      caret.right < Math.max(0, bounds.left) || caret.left > Math.min(window.innerWidth, bounds.right))) return
    const left = view.dom.getBoundingClientRect().left + parseFloat(getComputedStyle(view.dom).paddingLeft)
    return { top: caret.top, bottom: caret.bottom, left }
  }, [editor, caretTarget, outputPosition])
  const localCover = useObjectURL(entry.cover)
  const coverURL = localCover || previewCover(path, entry.article)

  useEffect(() => {
    if (!dirty) return
    function check(event: BeforeUnloadEvent) { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', check)
    return () => window.removeEventListener('beforeunload', check)
  }, [dirty])

  function update(change: Partial<Article>) {
    setEntry(previous => ({ ...previous, article: { ...previous.article, ...change } }))
    setNotice('')
    setFieldError(undefined)
  }

  function switchTo(next: number, list: DraftEntry[]) {
    ai.reset()
    setAiPrompt(undefined)
    setAiTab(undefined)
    setImagePurpose(undefined)
    setGeneratedCover(undefined)
    setIndex(next)
    setEntry(list[next])
    setGeneration(previous => previous + 1)
    setFieldError(undefined)
    setFailure('')
  }

  function proceed(next: Next, stage = false) {
    setPending(undefined)
    if (next === 'close') {
      ai.stop()
      window.close()
      void navigate(`${path}?view=${platform ? 'drafts' : 'wechat-drafts'}`, { replace: true })
      return
    }
    if (next === 'reload') {
      if (base) {
        setSaving(true)
        const detail = platformDraft ? platformDraftPath(path, platformDraft.id) : contentDetail(path, 'drafts', base.media_id ?? '')
        void api<Draft | PlatformDraft>(detail).then(loaded => {
          setBase(loaded)
          const list = entriesFrom(loaded)
          setEntries(list)
          switchTo(Math.min(index, list.length - 1), list)
          setRefreshRequired(false)
          setNotice(platform ? '已重新读取平台草稿' : '已重新读取微信草稿')
        }, cause => setFailure(errorText(cause))).finally(() => setSaving(false))
      }
      return
    }
    const list = stage ? stageArticle(entries, index, entry) : entries
    if (next === 'add') {
      const nextList = [...list, blank()]
      setEntries(nextList)
      switchTo(nextList.length - 1, nextList)
      requestAnimationFrame(() => title.current?.focus())
    } else {
      setEntries(list)
      switchTo(next, list)
    }
  }

  function go(next: Next) {
    if (saving || pushing || next === index || next === 'add' && (readOnly || entries.length >= 8)) return
    ai.stop()
    const leaving = next === 'close' || next === 'reload'
    if (leaving ? dirty : currentDirty && !platform) setPending(next)
    else proceed(next, platform && !leaving)
  }

  function removeAdded(removed: number) {
    const list = entries.filter((_, i) => i !== removed)
    setEntries(list)
    setRemoveIndex(undefined)
    if (removed === index) {
      const staged = base && list.length === base.articles.length ? list.findIndex((item, i) =>
        item.cover || Object.keys(editFields(item.article, base.articles[i])).length > 0) : -1
      switchTo(staged >= 0 ? staged : Math.min(index, list.length - 1), list)
    }
    else if (removed < index) setIndex(index - 1)
  }

  function requestRemove(removed: number) {
    const item = removed === index ? entry : entries[removed]
    if (item.cover || Object.keys(editFields(item.article)).length > 0) setRemoveIndex(removed)
    else removeAdded(removed)
  }

  function focusInvalid(field: InvalidField) {
    requestAnimationFrame(() => {
      const target = field === 'title' ? title.current : field === 'cover' ? coverField.current :
        field === 'body' ? body.current?.querySelector<HTMLElement>('[contenteditable]') ?? body.current : undefined
      if (field === 'source') source.current?.focus()
      target?.focus()
      target?.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-4px)' }, { transform: 'translateX(4px)' },
        { transform: 'translateX(0)' }], { duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 240 })
    })
  }

  function validate(item: DraftEntry): { field: InvalidField; message: string } | undefined {
    if (!item.article.title?.trim()) return { field: 'title', message: '请输入文章标题' }
    const markup = item.article.content ?? ''
    const doc = new DOMParser().parseFromString(markup, 'text/html')
    if (!doc.body.textContent?.trim() && !doc.body.querySelector('img,video,audio,iframe,mpvoice,mpvideo')) return { field: 'body', message: '请输入正文' }
    if (!item.article.thumb_media_id && !item.article.cover_asset_id && !item.cover) return { field: 'cover', message: '请上传或选择封面' }
    if (item.article.content_source_url?.trim() && !safeExternalURL(item.article.content_source_url.trim())) {
      return { field: 'source', message: '请输入以 http:// 或 https:// 开头的原文链接' }
    }
    return undefined
  }

  function checkRequired(current: DraftEntry[], indices: number[]) {
    for (const i of indices) {
      const invalid = validate(current[i])
      if (!invalid) continue
      if (i !== index) {
        setEntries(current)
        switchTo(i, current)
      }
      setFieldError(invalid)
      focusInvalid(invalid.field)
      return false
    }
    return true
  }

  async function savePlatform(current: DraftEntry[]) {
    for (const [i, candidate] of current.entries()) {
      if (!candidate.cover || candidate.uploadedId) continue
      const uploaded = await uploadDraftAsset(path, candidate.cover)
      const staged = { ...candidate, uploadedId: uploaded.id }
      current[i] = staged
      if (i === index) setEntry(staged)
      else setEntries(previous => stageArticle(previous, i, staged))
    }
    const articles = current.map(platformArticleInput)
    const saved = await api<PlatformDraft>(platformDraft ? platformDraftPath(path, platformDraft.id) : `${path}/platform-drafts`, {
      method: platformDraft ? 'PATCH' : 'POST', body: { revision: platformDraft?.revision, articles },
    })
    notifyContent(path, 'drafts')
    if (!platformDraft) {
      await navigate(platformDraftEditorPath(path, saved.id), { replace: true, state: { activeIndex: index } })
      return
    }
    const list = entriesFrom(saved)
    setBase(saved)
    setEntries(list)
    setEntry(list[index])
    if (list[index].article.content !== articles[index].content) {
      ai.reset()
      setGeneration(previous => previous + 1)
    }
    setNotice('已保存到平台草稿')
  }

  async function save() {
    const mode = targetDraftSave(base?.media_id, base?.articles.length ?? 0, entries.length)
    const current = stageArticle(entries, index, entry)
    const indices = mode === 'update' ? [index] : current.map((_, i) => i)
    if (!platform && !checkRequired(current, indices)) return
    ai.stop()
    setAiPrompt(undefined)
    setSaving(true)
    setFailure('')
    setNotice('')
    try {
      if (platform) { await savePlatform(current); return }
      for (const i of indices) {
        const candidate = current[i]
        if (!candidate.cover || candidate.uploadedId) continue
        const uploaded = await uploadContentFile(path, candidate.cover, 'image')
        if (!uploaded.media_id) throw new ApiError('微信未返回封面素材 ID，请重新上传。', 502)
        const staged = { ...candidate, uploadedId: uploaded.media_id }
        current[i] = staged
        if (i === index) setEntry(staged)
        else setEntries(previous => stageArticle(previous, i, staged))
        notifyContent(path, 'materials')
      }
      const articles = current.map(item => {
        const article = { ...item.article }
        if (item.uploadedId) article.thumb_media_id = item.uploadedId
        if (article.content_source_url) article.content_source_url = article.content_source_url.trim()
        return article
      })
      let saved: Draft
      if (mode === 'update' && base) {
        saved = await api<Draft>(`${path}/drafts`, { method: 'PATCH', body: {
          media_id: base.media_id, index, article_revision: entry.article.article_revision ?? base.articles[index].article_revision,
          article: editFields(articles[index], base.articles[index]),
        } })
      } else {
        saved = await api<Draft>(`${path}/drafts`, { method: 'POST', body: {
          articles: articles.map((article, i) => editFields(article, base?.articles[i])),
          ...(mode === 'copy' && base ? { source_media_id: base.media_id, source_revision: base.revision } : {}),
        } })
      }
      notifyContent(path, 'wechat-drafts')
      if (saved.media_id !== base?.media_id) {
        await navigate(draftEditorPath(path, saved.media_id), { replace: true, state: { fromSave: true } })
        return
      }
      if (!saved.revision) {
        const written = base!.articles.map((article, i) => i === index ? articles[index] : article)
        const savedEntries = stageArticle(entries, index, { article: written[index] })
        setBase({ ...saved, articles: written })
        setEntries(savedEntries)
        setEntry(savedEntries[index])
        setRefreshRequired(true)
        setNotice('已保存到微信。继续编辑前请重新读取草稿。')
        return
      }
      const list = entriesFrom(saved).map((item, i) => {
        const staged = entries[i]
        return mode === 'update' && i !== index && staged &&
          (staged.cover || Object.keys(editFields(staged.article, base?.articles[i])).length > 0) ? staged : item
      })
      setBase(saved)
      setEntries(list)
      setEntry(list[index])
      if (list[index].article.content !== articles[index].content) {
        ai.reset()
        setGeneration(previous => previous + 1)
      }
      setNotice('已保存到微信')
    } catch (cause) { setFailure(errorText(cause)) } finally { setSaving(false) }
  }

  function requestPush() {
    if (!platformDraft || dirty || !canPush || pushPending || locked) return
    const current = stageArticle(entries, index, entry)
    if (checkRequired(current, current.map((_, i) => i))) setPush(true)
  }

  async function sendToWechat() {
    if (!platformDraft) return
    setPushing(true)
    setNotice('')
    try {
      const saved = await api<PlatformDraft>(`${platformDraftPath(path, platformDraft.id)}/push`, {
        method: 'POST', body: { revision: platformDraft.revision, ...(wechatState === 'conflict' ? { force_new: true } : {}) },
      })
      setBase(saved)
      notifyContent(path, 'drafts')
      notifyContent(path, 'wechat-drafts')
      const failed = saved.articles.findIndex(article => article.id && article.id === saved.failed_article_id)
      if (failed >= 0 && failed !== index) switchTo(failed, entries)
      if (saved.push_error) setFailure(saved.push_error)
      if (platformDraftState(saved).pushed) setNotice('已推送到微信草稿箱')
    } finally { setPushing(false) }
  }

  function openAI(operation: Exclude<AIOperation, 'continue'>) {
    if (!editor || aiLocked || ai.state?.status === 'running') return
    const target = aiTarget(editor.state, operation === 'format' ? 'selection' : 'all')
    if (operation === 'format') {
      setAiTab('preview')
      void ai.start({ operation, blocks: target.blocks }, target)
    } else {
      if (operation === 'compose') ai.reset()
      setAiPrompt({ operation, target })
    }
  }

  function closeAiPrompt() {
    if (aiPrompt?.operation === 'continue') {
      if (ai.state?.request.operation === 'continue') ai.stop()
      if (editor && !editor.isDestroyed) editor.view.focus()
    }
    setAiPrompt(undefined)
  }

  function stopAI() {
    ai.stop()
    setAiPrompt(previous => previous?.operation === 'continue' ? undefined : previous)
  }

  function submitAI(instruction: string, direction: string) {
    if (!editor || !aiPrompt || aiLocked) return
    const { operation, target } = aiPrompt
    const title = entry.article.title ?? ''
    const request: AIRequest = { operation, title, instruction, direction }
    if (operation === 'continue') {
      request.context_heading = target.heading
      request.blocks = target.blocks
      setAiTab('preview')
      editor.view.focus()
      void ai.start(request, target).then(() => {
        if (editor.isDestroyed || editor.state.doc !== target.doc) setAiPrompt(previous => previous === aiPrompt ? undefined : previous)
      })
      return
    }
    if (operation === 'write') request.selection = selectedAiText(target)
    if (!request.selection && operation !== 'draft' && operation !== 'compose' && !editor.isEmpty) request.blocks = target.blocks
    setAiPrompt(undefined)
    setAiTab(request.selection || operation === 'review' ? 'results' : 'preview')
    void ai.start(request, target)
  }

  function phonePreview(html?: string) {
    return <>
      <div className="oa-preview-heading">{!canAI && <h2>实时预览</h2>}
        <Button type="text" size="small" onClick={() => setPreview({ html })}>放大</Button></div>
      <ArticlePreview article={previewArticle(html)} path={path} cover={coverURL} accountName={account.nick_name} />
    </>
  }

  function previewArticle(html?: string): Article {
    return { ...entry.article, content: html ?? entry.article.content,
      show_cover_pic: entry.article.show_cover_pic ?? (platform ? 1 : undefined) }
  }

  async function adoptGeneratedImage(id: string) {
    if (imagePurpose === 'cover') {
      const blob = await imageApi(`${path}/draft-assets/${encodeURIComponent(id)}`)
      setGeneratedCover(new File([blob], 'generated-cover', { type: blob.type }))
    } else if (editor && editor.isEditable) {
      editor.chain().focus().insertContent({ type: 'image', attrs: { src: draftAssetURL(path, id), draftAsset: id, alt: '' } }).run()
    }
  }

  const creatingCopy = !platform && !!base && entries.length > base.articles.length
  const canStage = pending !== undefined && pending !== 'close' && pending !== 'reload' &&
    (!base || entries.length > base.articles.length || pending === 'add')
  const showPublish = canPublish && (!platform || !!platformDraft)
  const canPublishRevision = !!base?.revision && !dirty && !saving && !pushing && !refreshRequired &&
    (!platform || pushed && !locked && !pushPending && !['partial', 'conflict', 'missing'].includes(wechatState ?? ''))
  const composing = aiState?.status === 'running' && !!aiState.request.guided
  const promptVisible = aiPrompt && (aiPrompt.operation !== 'continue' || aiPrompt.target.doc === editor?.state.doc)
  return <div className="oa-editor" onKeyDownCapture={event => {
    if (event.key === 'Escape' && !event.defaultPrevented && !event.nativeEvent.isComposing &&
      aiState?.status === 'running' && (caretTarget || aiState.request.operation === 'continue') &&
      event.target instanceof Element && !event.target.closest('[role="dialog"], [role="alertdialog"], [role="menu"]')) {
      event.preventDefault()
      event.stopPropagation()
      stopAI()
    }
  }}>
    <header className="oa-editor-header">
      <WeChatAccountHeading account={account} />
      <div className="oa-editor-status" role="status">{saving ? '正在保存…' : pushing ? '正在推送…' :
        notice || (dirty ? '有未保存的修改' : base ? platform ? '已保存' : '已保存到微信' : '新建图文')}</div>
      <Space size={8}>
        <WorkspaceCredits workspaceId={workspace.tenant_id} name={workspace.name} />
        <Button icon={<EyeOutlined aria-hidden />} onClick={() => setPreview({})}>预览</Button>
        {base && (failure || refreshRequired) && <Button disabled={saving} onClick={() => go('reload')}>重新读取</Button>}
        {canManage && !locked && <Button type={canPublishRevision ? 'default' : 'primary'} icon={<SaveOutlined aria-hidden />} loading={saving}
          disabled={readOnly || composing || pushing || refreshRequired || !!base && (platform ? !dirty : !creatingCopy && !currentHasChanges)} onClick={() => void save()}>
          {creatingCopy ? '保存为新草稿' : '保存草稿'}</Button>}
        {platform && canManage && !locked && <Button icon={<UploadOutlined aria-hidden />} loading={pushing}
          disabled={!platformDraft || !canPush || dirty || saving || pushPending || pushed && !needsRepush}
          onClick={requestPush}>推送到微信</Button>}
        {showPublish && !locked && <Button type="primary" icon={<SendOutlined aria-hidden />} disabled={!canPublishRevision}
          onClick={() => setPublish(true)}>发布</Button>}
        <Button type="text" aria-label="关闭编辑页" icon={<CloseOutlined aria-hidden />} onClick={() => go('close')} />
      </Space>
    </header>
    <div className="oa-editor-columns">
      <aside className="oa-editor-group">
        <h2>本组文章 <span>{entries.length}/8</span></h2>
        <div className="oa-editor-articles">{entries.map((item, i) =>
          <div className="oa-editor-row" key={i}>
            <EditorCard path={path} entry={i === index ? entry : item} index={i} active={i === index} onClick={() => go(i)} />
            {canManage && !locked && entries.length > 1 && (platform || i >= (base?.articles.length ?? 0)) &&
              <Button type="text" size="small" disabled={saving || pushing} icon={<CloseOutlined aria-hidden />}
                aria-label={`移除第 ${i + 1} 篇`} title={platform ? '移除文章' : '移除未保存的文章'} onClick={() => requestRemove(i)} />}
          </div>)}</div>
        {canManage && !locked && <Button className="oa-add-article" type="dashed" block icon={<PlusOutlined aria-hidden />}
          disabled={saving || pushing || entries.length >= 8} onClick={() => go('add')}>新增文章</Button>}
        {creatingCopy && <p className="oa-copy-hint subtle">保存后将生成一组新草稿，原草稿仍可查看。</p>}
        {platform && <div className="oa-draft-sync">
          <span>当前版本 <strong>{pushed && !dirty ? '已推送' : '未推送'}</strong></span>
          <span>最近推送 <span>{dateText(platformDraft?.last_pushed_at)}</span></span>
          <span>微信端 <WechatDraftStatus state={wechatState} /></span>
          {!canPush && canManage && !locked && <p className="subtle">微信草稿权限就绪后即可推送。</p>}
          {platformDraft?.publish_job_id && <Link to={`${path}?view=records&job=${encodeURIComponent(platformDraft.publish_job_id)}`}>查看发布记录</Link>}
          <ExternalLink url={entry.article.article_url}>打开微信文章</ExternalLink>
          {canManage && platformDraft && <Button size="small" onClick={() => setCopy(true)}>复制为新草稿</Button>}
          {canPush && canManage && needsPushReview && <Button size="small" onClick={() => { setResolvedMediaID(''); setResolve(true) }}>核对推送</Button>}
          {platformDraft && ['pushing', 'publishing', 'publish_unknown', 'pending', 'unknown'].includes(wechatState ?? '') &&
            <Button size="small" disabled={saving || pushing} onClick={() => go('reload')}>刷新状态</Button>}
        </div>}
      </aside>
      <aside className="oa-editor-settings">
        <h2>发布设置</h2>
        <fieldset disabled={saving || pushing || readOnly || refreshRequired}>
          <div className="oa-setting"><h3>封面 {!platform && <span className="oa-required">*</span>}</h3>
            <CoverPicker key={generation} path={path} cover={coverURL} focused={coverField} disabled={saving || pushing || readOnly || refreshRequired}
              canSelect={canPush} onGenerate={platform ? () => setImagePurpose('cover') : undefined}
              generationNeedsSave={platform && !canGenerateImage} generated={generatedCover} onDismissGenerated={() => setGeneratedCover(undefined)}
              onCrop={file => { setEntry(previous => ({
                article: { ...previous.article, thumb_media_id: '', thumb_url: '', ...(platform ? { cover_asset_id: '' } : {}) }, cover: file,
              })); setFieldError(undefined) }}
              onSelect={item => {
                setEntry(previous => ({ article: { ...previous.article, thumb_media_id: item.media_id, thumb_url: '', ...(platform ? { cover_asset_id: '' } : {}) } }))
                setFieldError(undefined)
              }} />
            {fieldError?.field === 'cover' && <p className="oa-inline-error">{fieldError.message}</p>}
          </div>
          <label className="oa-setting">摘要<Input.TextArea value={entry.article.digest ?? ''} rows={3} maxLength={128}
            onChange={event => update({ digest: event.target.value })} /></label>
          <label className="oa-setting">阅读原文链接<Input.TextArea ref={source} rows={2} maxLength={1024} value={entry.article.content_source_url ?? ''}
            status={fieldError?.field === 'source' ? 'error' : undefined} onChange={event => update({ content_source_url: event.target.value })} />
            {fieldError?.field === 'source' && <p className="oa-inline-error">{fieldError.message}</p>}</label>
          <div className="oa-setting"><h3 id="oa-comment-label">留言设置</h3>
            <Radio.Group aria-labelledby="oa-comment-label" value={commentSetting(entry.article)} onChange={event => {
              const value = event.target.value as CommentSetting
              update({ need_open_comment: value === 'off' ? 0 : 1, only_fans_can_comment: value === 'fans' ? 1 : 0 })
            }}>
              {(Object.keys(commentLabels) as CommentSetting[]).map(value => <Radio key={value} value={value}>{commentLabels[value]}</Radio>)}
            </Radio.Group>
          </div>
        </fieldset>
        <ExternalLink url={entry.article.url}>打开微信临时预览</ExternalLink>
      </aside>
      <main className="oa-editor-body">
        <div className="oa-editor-paper">
          {(failure || platformDraft?.push_error) && <Alert className="oa-editor-alert" type="error" showIcon title={failure || platformDraft?.push_error} />}
          <input ref={title} className="oa-draft-title" aria-label="标题" placeholder="请输入标题" maxLength={32}
            value={entry.article.title ?? ''} readOnly={saving || pushing || readOnly || refreshRequired} onChange={event => {
              if (aiState?.request.operation !== 'compose') ai.invalidate()
              update({ title: event.target.value })
            }} />
          {fieldError?.field === 'title' && <p className="oa-inline-error">{fieldError.message}</p>}
          <Input className="oa-draft-author" aria-label="作者" placeholder="作者（选填）" maxLength={16} value={entry.article.author ?? ''}
            readOnly={saving || pushing || readOnly || refreshRequired} onChange={event => update({ author: event.target.value })} />
          <RichText key={generation} path={path} platform={platform} html={entry.article.content} focused={body} disabled={unsupportedArticle}
            locked={saving || pushing || readOnly || refreshRequired}
            onEditor={setEditor} rewriteTarget={ai.rewriteTarget} onGenerateImage={canGenerateImage ? () => setImagePurpose('body') : undefined}
            toolbar={canAI && editor && <AiToolbar editor={editor} canCompose={platform} locked={aiLocked || ai.state?.status === 'running'} onAction={openAI} />}
            onContinue={aiLocked || ai.state?.status === 'running' ? undefined : (target, anchor) => {
              ai.reset()
              setAiPrompt({ operation: 'continue', target, anchor })
            }}
            onChange={value => { if (!saving && !pushing && !readOnly && !refreshRequired) update({ content: value }) }} />
          {fieldError?.field === 'body' && <p className="oa-inline-error">{fieldError.message}</p>}
        </div>
      </main>
      <aside className="oa-editor-preview">
        {canAI && editor ? <AiResults ai={ai} editor={editor} locked={aiLocked}
          caretPopupVisible={!!caretTarget && caretPopupVisible} title={entry.article.title ?? ''} tab={aiTab} onTabChange={setAiTab} onStop={stopAI}
          preview={phonePreview} locateTitle={(from, to) => { title.current?.focus(); title.current?.setSelectionRange(from, to) }} /> : phonePreview()}
      </aside>
    </div>
    {caretTarget && aiState && <AiPopup anchor={thinkingAnchor} label="AI 编辑进度" thinking onVisibilityChange={setCaretPopupVisible}>
      <AiThinking line={aiState.thinking} label={aiState.illustrating ? '制作配图与封面' : aiStageLabel[aiState.stage]} credit={aiState.credit} stop={stopAI} />
    </AiPopup>}
    {aiPrompt?.operation === 'compose' && !aiLocked && <ComposeDialog state={aiState} hasCover={!!coverURL}
      onClose={() => { ai.reset(); closeAiPrompt() }} onStop={stopAI}
      onSubmit={(request, images, onQuestion) => {
        composeSeed.current = { title: entry.article.title, digest: entry.article.digest }
        setAiTab('preview')
        return ai.start({ ...request, title: entry.article.title }, aiPrompt.target, {
          images, onQuestion, makeCover: !coverURL,
          onCover: file => setEntry(previous => previous.cover || previous.article.cover_asset_id || previous.article.thumb_media_id
            ? previous : { ...previous, cover: file }),
        })
      }} />}
    {aiPrompt && aiPrompt.operation !== 'compose' && promptVisible && !aiLocked && <AiWriting key={aiPrompt.operation} prompt={aiPrompt} title={entry.article.title ?? ''}
      state={ai.state} onClose={closeAiPrompt} onSubmit={submitAI} />}
    {preview && <Modal open centered title="手机预览" width={466} onCancel={() => setPreview(undefined)} footer={<Button onClick={() => setPreview(undefined)}>关闭</Button>}>
      <ArticlePreview article={previewArticle(preview.html)} path={path} cover={coverURL} accountName={account.nick_name} />
    </Modal>}
    {imagePurpose && platformDraft && entry.article.id && <ImageGeneration path={path} workspaceID={workspace.tenant_id} draftID={platformDraft.id}
      articleID={entry.article.id} purpose={imagePurpose} hint={entry.article.image_hint} onAdopt={adoptGeneratedImage}
      onClose={() => setImagePurpose(undefined)} />}
    {pending !== undefined && <Modal open centered title="还有内容未保存" onCancel={() => setPending(undefined)} footer={[
      <Button key="continue" onClick={() => setPending(undefined)}>继续编辑</Button>,
      ...(canStage ? [<Button key="stage" onClick={() => proceed(pending, true)}>暂存本篇并切换</Button>] : []),
      <Button key="discard" danger type="primary" onClick={() => proceed(pending)}>{pending === 'close' ? '放弃修改并关闭' : pending === 'reload' ? '放弃修改并重新读取' : '放弃修改并切换'}</Button>,
    ]}><p>{pending === 'close' || pending === 'reload' ? '离开当前编辑状态后，未保存的输入将丢失。' : '切换后，这篇文章将恢复到上一次保存或暂存的内容。'}</p></Modal>}
    {removeIndex !== undefined && <Modal open centered title="移除文章" okText="移除文章" cancelText="取消"
      okButtonProps={{ danger: true }} onCancel={() => setRemoveIndex(undefined)} onOk={() => removeAdded(removeIndex)}>
      <p>{platform ? `下一次保存时将从平台草稿移除第 ${removeIndex + 1} 篇文章。` : `第 ${removeIndex + 1} 篇文章的内容将丢失。`}</p>
    </Modal>}
    {platformDraft && copy && <CopyDraftDialog path={path} id={platformDraft.id} onClose={() => setCopy(false)} />}
    {push && <ConfirmAction title={wechatState === 'conflict' ? '推送为新的微信草稿' : '推送到微信草稿箱'} okText="确认推送"
      onClose={() => setPush(false)} run={sendToWechat}>
      <p>将当前保存版本推送到「{account.nick_name || account.appid}」的微信草稿箱。</p>
      <ul className="oa-publish-titles">{base?.articles.map((article, i) => <li key={i}>{article.title || '未命名文章'}</li>)}</ul>
    </ConfirmAction>}
    {platformDraft && resolve && <ConfirmAction title="核对微信草稿" okText={resolvedMediaID.trim() ? '关联草稿' : '解除待核对'}
      danger={!resolvedMediaID.trim()} onClose={() => setResolve(false)} run={async () => {
        const id = resolvedMediaID.trim()
        const saved = await api<PlatformDraft>(`${platformDraftPath(path, platformDraft.id)}/push/resolve`,
          { method: 'POST', body: id ? { media_id: id } : {} })
        setBase(saved)
        notifyContent(path, 'drafts')
        notifyContent(path, 'wechat-drafts')
      }}>
      <p>请先核对微信草稿箱。找到本次推送的草稿时填写素材 ID，确认没有对应草稿时可解除待核对。</p>
      <label className="oa-setting">微信草稿素材 ID<Input value={resolvedMediaID} onChange={event => setResolvedMediaID(event.target.value)} /></label>
    </ConfirmAction>}
    {publish && base && <ConfirmAction title="发布图文" okText="提交微信发布" onClose={() => setPublish(false)} run={async () => {
      const job = await api<PublishJob>(platformDraft ? `${platformDraftPath(path, platformDraft.id)}/publish` : `${path}/publish-jobs`, {
        method: 'POST', body: { ...(platformDraft ? {} : { media_id: base.media_id }), revision: base.revision },
      })
      notifyContent(path, 'records')
      notifyContent(path, 'drafts')
      notifyContent(path, 'wechat-drafts')
      await navigate(`${path}?view=records&job=${encodeURIComponent(job.id)}`)
    }}><p>将本组 {base.articles.length} 篇图文提交至「{account.nick_name || account.appid}」。微信确认后生成公开文章链接{platform ? '，平台原稿进入只读状态' : ''}。</p>
      <ul className="oa-publish-titles">{base.articles.map((article, i) => <li key={i}>{article.title || '未命名文章'}</li>)}</ul>
      <Link to={`${path}?view=records`} target="_blank" rel="noopener">查看发布记录</Link></ConfirmAction>}
  </div>
}

function EditorCard({ path, entry, index, active, onClick }: {
  path: ApiPath; entry: DraftEntry; index: number; active: boolean; onClick: () => void
}) {
  const cover = useObjectURL(entry.cover)
  return <button className="oa-article-select" aria-pressed={active} type="button" onClick={onClick}>
    <ArticleCard path={path} article={entry.article} cover={cover} index={index} />
  </button>
}
