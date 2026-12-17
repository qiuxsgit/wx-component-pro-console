import { CloseOutlined, EyeOutlined, FullscreenExitOutlined, FullscreenOutlined, MobileOutlined, PlusOutlined, SendOutlined, UploadOutlined, UserOutlined, WechatOutlined } from '@ant-design/icons'
import { Alert, Button, Input, Modal, Radio, Space } from 'antd'
import { closeHistory } from '@tiptap/pm/history'
import type { Editor } from '@tiptap/react'
import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { api, ApiError, errorText, type ApiPath } from '../../lib/api'
import { authorizerPath, type WeChatAccount, type WorkspaceDetail } from '../../lib/model'
import type { ChatSettingsChange } from '../../lib/officialAi'
import { commentSetting, contentPath, dateText, draftAssetURL, draftEditorPath, notifyContent, platformDraftEditorPath, platformDraftPath, previewCover, safeExternalURL, uploadContentFile, uploadDraftAsset, type Article, type Capabilities, type CommentSetting, type Draft, type PlatformDraft, type PublishJob } from '../../lib/officialContent'
import { useRequest } from '../../lib/useRequest'
import { Loading, RequestError, WeChatAccountHeading } from '../../ui'
import { WorkspaceCredits } from '../../WorkspaceCredits'
import { notifyWorkspaceCredits } from '../../lib/workspaceCredits'
import { ArticleCard, ArticlePreview, ExternalLink } from './ArticleDetail'
import { AiComparison, RewriteModal } from './AiResults'
import { AiPopup } from './AiPopup'
import { AiThinking } from './AiThinking'
import { AiWriting } from './AiWriting'
import { commentFields, settingsChange } from './chatEditing'
import { aiTarget, continuationTarget } from './aiEditor'
import { ConfirmAction } from './ContentActions'
import { contentDetail } from './ContentList'
import { useObjectURL } from './CoverCrop'
import { CoverPicker } from './CoverPicker'
import { ImageGeneration } from './ImageGeneration'
import { ImageSuggestion } from './ImageSuggestion'
import { bodyPlan, type ImagePlan } from './imagePlan'
import { imageCost, pendingImageJob, type ImagePurpose } from './imageJob'
import { slotPosition } from './imageSlot'
import { startImage, useImagePolling } from './useImagePolling'
import { editFields, platformArticleInput, platformDraftState, stageArticle, targetDraftSave, type DraftEntry } from './draftEditing'
import { CopyDraftDialog, WechatDraftStatus } from './PlatformDrafts'
import { RichText } from './RichText'
import { aiStageLabel } from './thinkingLine'
import { useAiEditing } from './useAiEditing'
import './content.css'

export function OfficialDraftEditor({ workspace, appid }: { workspace: WorkspaceDetail; appid: string }) {
  const [search] = useSearchParams()
  const [handoff, setHandoff] = useState<{ id: string; articleID: string; plans: ImagePlan[] }>()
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
    initialImages={handoff && handoff.id === draftID && handoff.articleID === initialDraft?.articles[location.state?.activeIndex ?? 0]?.id ? handoff.plans : []}
    onFirstSave={(id, articleID, plans) => setHandoff({ id, articleID, plans })}
    initialIndex={typeof location.state?.activeIndex === 'number' ? location.state.activeIndex : 0} platform={platform}
    canManage={canManage} canPush={available} canAI={canManage && !!capabilities?.ai?.available}
    canPublish={!!capabilities?.publish.available && workspace.permissions.includes('oa.publish')} />
}

type Exit = 'close' | 'reload'
type Next = number | 'add' | Exit
type InvalidField = 'title' | 'body' | 'cover' | 'source'

const blank = (): DraftEntry => ({ article: {} })
const entriesFrom = (draft?: Draft | PlatformDraft) => draft?.articles?.length ? draft.articles.map(article => ({ article })) : [blank()]

function DraftWorkspace({ path, workspace, initialDraft, initialIndex, initialImages, onFirstSave, account, platform, canManage, canPush, canPublish, canAI }: {
  initialImages: ImagePlan[]; onFirstSave: (id: string, articleID: string, plans: ImagePlan[]) => void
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
  const imageKey = entry.article.id ?? 'new-' + index
  const recoveryKey = initialDraft && 'id' in initialDraft ? 'oa:images:' + path + '/' + initialDraft.id : ''
  const [images, setImages] = useState<Record<string, ImagePlan[]>>(() => {
    if (initialImages.length) return { [imageKey]: initialImages }
    if (!recoveryKey) return {}
    try { return JSON.parse(sessionStorage.getItem(recoveryKey) || '{}') }
    catch { return {} }
  })
  const plans = images[imageKey] ?? []
  const submitting = plans.some(plan => plan.submitting)
  const hasImageJobs = entries.some(({ article }, i) =>
    images[article.id ?? 'new-' + i]?.some(plan => plan.job || plan.submitting))
  useEffect(() => {
    if (!recoveryKey) return
    const tasks = Object.entries(images).flatMap(([key, items]) => {
      const jobs = items.filter(item => item.job).map(item => ({ ...item, submitting: false, reveal: false }))
      return jobs.length ? [[key, jobs]] : []
    })
    try {
      if (tasks.length) sessionStorage.setItem(recoveryKey, JSON.stringify(Object.fromEntries(tasks)))
      else sessionStorage.removeItem(recoveryKey)
    } catch { /* Private browsing may disable session storage. */ }
  }, [images, recoveryKey])
  const [imagePurpose, setImagePurpose] = useState<ImagePurpose>()
  const coverPlan = plans.find(plan => plan.purpose === 'cover')
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState('')
  const [failure, setFailure] = useState('')
  const [refreshRequired, setRefreshRequired] = useState(false)
  const [cardWarning, setCardWarning] = useState('')
  const [fieldError, setFieldError] = useState<{ field: InvalidField; message: string }>()
  const [editor, setEditor] = useState<Editor | null>(null)
  const [continuePrompt, setContinuePrompt] = useState<string>()
  const [caretPopupVisible, setCaretPopupVisible] = useState(false)
  const [focusMode, setFocusMode] = useState(false)
  const title = useRef<HTMLTextAreaElement>(null)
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
    onImages: suggestImages,
    onCompose: metadata => {
      setEntry(previous => {
        const seed = composeSeed.current
        if (!seed) return previous
        const article = { ...previous.article }
        if (!seed.title?.trim() && seed.title === article.title && metadata.title.trim()) article.title = Array.from(metadata.title.trim()).slice(0, 32).join('')
        if (!seed.digest?.trim() && seed.digest === article.digest && metadata.digest.trim()) article.digest = Array.from(metadata.digest.trim()).slice(0, 128).join('')
        if (metadata.image_hint.trim()) article.image_hint = metadata.image_hint.trim()
        return { ...previous, article }
      })
    },
  })
  const aiState = ai.state
  const aiBusy = ai.chatting || aiState?.status === 'running'
  const caretTarget = aiState?.status === 'running' && aiState.request.operation === 'continue' ? aiState.target : undefined
  const outputPosition = aiState?.outputPosition
  const thinkingAnchor = useCallback(() => {
    if (!editor || !caretTarget || editor.isDestroyed) return
    const state = editor.state
    if (outputPosition === undefined && state.doc !== caretTarget.doc) return
    const position = outputPosition ?? caretTarget.caret ?? caretTarget.to
    const view = editor.view
    const caret = view.coordsAtPos(position)
    const bounds = body.current?.closest('.oa-editor-body')?.getBoundingClientRect()
    const toolbar = body.current?.querySelector('.oa-rich-toolbar')?.getBoundingClientRect()
    if (bounds && (caret.bottom < Math.max(0, toolbar?.bottom ?? bounds.top) || caret.top > Math.min(window.innerHeight, bounds.bottom) ||
      caret.right < Math.max(0, bounds.left) || caret.left > Math.min(window.innerWidth, bounds.right))) return
    const left = view.dom.getBoundingClientRect().left + parseFloat(getComputedStyle(view.dom).paddingLeft)
    return { top: caret.top, bottom: caret.bottom, left }
  }, [editor, caretTarget, outputPosition])
  const localCover = useObjectURL(entry.cover)
  const coverURL = localCover || previewCover(path, entry.article)

  useImagePolling(path, workspace.tenant_id, coverPlan?.job, job => {
    if (coverPlan?.job?.id === job.id) changeImage(coverPlan.id, { job, error: undefined })
  }, error => { if (coverPlan) changeImage(coverPlan.id, { error }) })

  const finishCover = useEffectEvent((asset: string) => {
    if (!coverPlan?.job) return
    setCoverAsset(asset)
    setNotice(['已设为封面', imageCost(coverPlan.job), '请保存草稿'].filter(Boolean).join(' · '))
  })
  const completedCover = coverPlan?.job?.state === 'succeeded' ? coverPlan.job.asset_id : undefined
  useEffect(() => {
    if (completedCover && !saving && !pushing && !readOnly && !refreshRequired) finishCover(completedCover)
  }, [completedCover, saving, pushing, readOnly, refreshRequired])

  useEffect(() => {
    if (!dirty) return
    function check(event: BeforeUnloadEvent) { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', check)
    return () => window.removeEventListener('beforeunload', check)
  }, [dirty])

  function update(change: Partial<Article>) {
    if (ai.chatting) ai.stop()
    setEntry(previous => ({ ...previous, article: { ...previous.article, ...change } }))
    setNotice('')
    setFieldError(undefined)
  }

  function remountEditor() {
    body.current?.closest('.oa-editor-body')?.scrollTo(0, 0)
    setEditor(null)
    setGeneration(previous => previous + 1)
  }

  function switchTo(next: number, list: DraftEntry[]) {
    ai.reset()
    setContinuePrompt(undefined)
    setImagePurpose(undefined)
    setNotice('')
    setIndex(next)
    setEntry(list[next])
    remountEditor()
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
          setCardWarning('')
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
    if (saving || pushing || submitting || next === index || next === 'add' && (readOnly || entries.length >= 8)) return
    ai.stop()
    const leaving = next === 'close' || next === 'reload'
    if (leaving ? dirty : currentDirty && !platform) setPending(next)
    else proceed(next, platform && !leaving)
  }

  function removeAdded(removed: number) {
    setImages(previous => {
      const remaining: Record<string, ImagePlan[]> = {}
      entries.forEach(({ article }, i) => {
        const items = previous[article.id ?? 'new-' + i]
        if (i !== removed && items) remaining[article.id ?? 'new-' + (i > removed ? i - 1 : i)] = items
      })
      return remaining
    })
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
    setFocusMode(false)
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
    if (!doc.body.textContent?.trim() && !doc.body.querySelector('img,video,audio,iframe,mpvoice,mpvideo,mp-miniprogram,mp-common-profile')) return { field: 'body', message: '请输入正文' }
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

  async function savePlatform(current: DraftEntry[], generate?: ImagePlan) {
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
    const articleID = saved.articles[index].id!
    const result = generate && await submitImage(generate, saved.id, articleID)
    const nextPlans = result ? [...plans.filter(plan => plan.id !== result.id), result] : plans
    if (!platformDraft) {
      if (nextPlans.length) onFirstSave(saved.id, articleID, nextPlans)
      await navigate(platformDraftEditorPath(path, saved.id), { replace: true, state: { activeIndex: index } })
      return
    }
    setImages(previous => {
      const updated = { ...previous }
      saved.articles.forEach((article, i) => {
        const key = 'new-' + i
        if (article.id && updated[key]) {
          updated[article.id] = i === index ? nextPlans : updated[key]
          delete updated[key]
        }
      })
      return updated
    })
    const list = entriesFrom(saved).map((item, i) => ({ ...item, coverOriginal: current[i]?.coverOriginal }))
    setBase(saved)
    setEntries(list)
    setEntry(list[index])
    if (list[index].article.content !== articles[index].content) {
      ai.reset()
      remountEditor()
    }
    setNotice('已保存到平台草稿')
  }

  async function save(generate?: ImagePlan, currentEntry = entry) {
    const mode = targetDraftSave(base?.media_id, base?.articles.length ?? 0, entries.length)
    const current = stageArticle(entries, index, currentEntry)
    const indices = mode === 'update' ? [index] : current.map((_, i) => i)
    if (!platform && !checkRequired(current, indices)) return
    ai.stop()
    setSaving(true)
    setFailure('')
    setNotice('')
    try {
      if (platform) { await savePlatform(current, generate); return }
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
      if (saved.card_warning) {
        setCardWarning(`${saved.card_warning} 微信草稿 ID ${saved.media_id}`)
        setRefreshRequired(true)
        if (base && saved.media_id !== base.media_id) setBase({ ...base, media_id: saved.media_id })
        return
      }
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
        remountEditor()
      }
      setNotice('已保存到微信')
    } catch (cause) { setFailure(errorText(cause)) } finally { setSaving(false) }
  }

  function requestPush() {
    if (!platformDraft || hasImageJobs || dirty || !canPush || pushPending || locked) return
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

  function phonePreview(html?: string) {
    const article = html === undefined ? entry.article : { ...entry.article, content: html }
    return <ArticlePreview key={index} showEmpty={!base} article={article} path={path} accountName={account.nick_name} accountImage={account.head_img} wechat />
  }

  function suggestImages(next: ImagePlan[]) {
    if (!next.length) return
    setImages(previous => {
      const current = previous[imageKey] ?? []
      return { ...previous, [imageKey]: [...current, ...next.filter(plan =>
        plan.purpose !== 'cover' || !current.some(existing => existing.purpose === 'cover'))] }
    })
  }

  function applyChatSettings(result: ChatSettingsChange) {
    if (result.cover_prompt && (coverPlan?.submitting || pendingImageJob(coverPlan?.job?.state))) {
      throw new ApiError('封面正在生成，请等待完成后再试。', 409)
    }
    const { patch, reply } = settingsChange(result)
    update(patch)
    // 新篇生图会立即保存，需带上本轮刚写入的设置。
    if (result.cover_prompt) generateCover(result.cover_prompt, { ...entry, article: { ...entry.article, ...patch } })
    return reply
  }

  function generateCover(prompt: string, currentEntry = entry) {
    setImagePurpose(undefined)
    const plan: ImagePlan = { id: coverPlan?.id ?? crypto.randomUUID(), purpose: 'cover', prompt,
      requestID: coverPlan?.prompt === prompt ? coverPlan.requestID : undefined }
    if (coverPlan) changeImage(coverPlan.id, { ...plan, job: undefined, error: undefined })
    else suggestImages([plan])
    void generateImage(plan, currentEntry)
  }

  function setCoverAsset(asset: string) {
    if (ai.chatting) ai.stop()
    if (coverPlan) changeImage(coverPlan.id)
    setEntry(previous => ({ article: { ...previous.article, cover_asset_id: asset, thumb_media_id: '', thumb_url: '' } }))
    setFieldError(undefined)
    setNotice('')
  }

  function changeImage(id: string, update?: Partial<ImagePlan>) {
    setImages(previous => ({ ...previous, [imageKey]: (previous[imageKey] ?? []).flatMap(plan =>
      plan.id !== id ? [plan] : update ? [{ ...plan, ...update }] : []) }))
  }

  async function submitImage(plan: ImagePlan, draftID: string, articleID: string): Promise<ImagePlan> {
    const requestID = plan.requestID ?? crypto.randomUUID()
    try {
      const job = await startImage(path, workspace.tenant_id, {
        draft_id: draftID, article_id: articleID, purpose: plan.purpose, prompt: plan.prompt.trim(),
      }, requestID)
      return { ...plan, job, requestID: undefined, submitting: false, error: undefined }
    } catch (cause) {
      return { ...plan, job: undefined, submitting: false, requestID, error: errorText(cause) }
    }
  }

  async function generateImage(plan: ImagePlan, currentEntry = entry) {
    setNotice('')
    if (!platformDraft || !entry.article.id) {
      changeImage(plan.id, { submitting: true })
      await save(plan, currentEntry)
      changeImage(plan.id, { submitting: false })
      return
    }
    changeImage(plan.id, { submitting: true, error: undefined })
    changeImage(plan.id, await submitImage(plan, platformDraft.id, entry.article.id))
  }

  function generateChatImage(plan: ImagePlan) {
    suggestImages([plan])
    void generateImage(plan)
  }

  function quickImage() {
    if (!editor) return
    const { doc, selection } = editor.state
    const index = Math.min(selection.$from.index(0), doc.childCount - 1)
    const context = doc.child(index).textContent || doc.maybeChild(index - 1)?.textContent
    const plan = { ...bodyPlan(doc, index, entry.article.title ?? '', context), reveal: true }
    suggestImages([plan])
  }

  function applyImage(plan: ImagePlan, asset: string, manual: boolean) {
    if (!editor || editor.isDestroyed || !editor.isEditable) return false
    const { doc, selection, schema, tr } = editor.state
    if (doc.content.content.some(node => node.attrs.draftAsset === asset)) return true
    const position = manual ? selection.$from.depth ? selection.$from.after(1) : selection.from : slotPosition(editor.state, plan.id)
    if (position === undefined) return false
    const node = schema.nodes.image.create({ src: draftAssetURL(path, asset), draftAsset: asset, alt: '' })
    editor.view.dispatch(closeHistory(tr).insert(position, node))
    return true
  }

  function adoptGeneratedImage(id: string) {
    if (imagePurpose === 'cover') {
      if (ai.chatting) ai.stop()
      setCoverAsset(id)
    } else if (editor?.isEditable) {
      editor.chain().focus().insertContent({ type: 'image', attrs: { src: draftAssetURL(path, id), draftAsset: id, alt: '' } }).run()
    }
    setImagePurpose(undefined)
  }

  const creatingCopy = !platform && !!base && entries.length > base.articles.length
  const canStage = pending !== undefined && pending !== 'close' && pending !== 'reload' &&
    (!base || entries.length > base.articles.length || pending === 'add')
  const showPublish = canPublish && (!platform || !!platformDraft)
  const canPublishRevision = !hasImageJobs && !!base?.revision && !dirty && !saving && !pushing && !refreshRequired &&
    (!platform || pushed && !locked && !pushPending && !['partial', 'conflict', 'missing'].includes(wechatState ?? ''))
  const canPushRevision = !hasImageJobs && !!platformDraft && canPush && !dirty && !saving && !pushPending && (!pushed || needsRepush)
  const composing = aiState?.status === 'running' && !!aiState.request.guided
  const layout = aiState?.status === 'done' ? aiState.layout : undefined
  const showChat = canAI && !readOnly && !!editor
  function imageCard(plan: ImagePlan) {
    if (!editor || readOnly) return null
    return <ImageSuggestion key={plan.id} editor={editor} plan={plan} path={path} workspaceID={workspace.tenant_id}
      draftID={platformDraft?.id ?? ''} articleID={entry.article.id ?? ''}
      locked={saving || pushing || refreshRequired || aiBusy || !!aiState?.paragraphs || !!layout}
      onApply={(asset, manual) => {
        if (!applyImage(plan, asset, manual)) return false
        setNotice(['配图已插入', plan.job && imageCost(plan.job), '请保存草稿'].filter(Boolean).join(' · '))
        return true
      }}
      onChange={update => changeImage(plan.id, update)}
      onGenerate={() => void generateImage(plan)}
      onDismiss={() => changeImage(plan.id)} />
  }

  const saveButton = canManage && !locked && <Button type={canPushRevision || canPublishRevision && showPublish ? 'default' : 'primary'}
    loading={saving}
    disabled={readOnly || submitting || composing || pushing || refreshRequired || !!base && (platform ? !dirty : !creatingCopy && !currentHasChanges)}
    onClick={() => void save()}>{creatingCopy ? '保存为新草稿' : '保存草稿'}</Button>
  const heading = <div className="oa-document-heading">
    <textarea ref={title} className="oa-draft-title" aria-label="标题" placeholder="请输入标题" rows={1} maxLength={32}
      value={entry.article.title ?? ''} readOnly={saving || pushing || readOnly || refreshRequired}
      onKeyDown={event => {
        if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
          event.preventDefault()
          editor?.commands.focus('start')
        }
      }}
      onChange={event => {
        if (ai.chatting || aiState?.request.operation !== 'compose') ai.invalidate()
        update({ title: event.target.value.replace(/\n/g, '') })
      }} />
    {fieldError?.field === 'title' && <p className="oa-inline-error">{fieldError.message}</p>}
    <div className="oa-author-line">
      <Input variant="borderless" prefix={<UserOutlined aria-hidden />} aria-label="作者" placeholder="作者（选填）" maxLength={16}
        value={entry.article.author ?? ''} readOnly={saving || pushing || readOnly || refreshRequired}
        onChange={event => update({ author: event.target.value })} />
      <span>标题 {entry.article.title?.length ?? 0} / 32</span>
    </div>
  </div>
  return <div className="oa-editor" onKeyDownCapture={event => {
    if (event.key === 'Escape' && !event.defaultPrevented && !event.nativeEvent.isComposing &&
      aiBusy &&
      event.target instanceof Element && !event.target.closest('[role="dialog"], [role="alertdialog"], [role="menu"]')) {
      event.preventDefault()
      event.stopPropagation()
      ai.stop()
    }
  }}>
    <header className="oa-editor-header">
      <WeChatAccountHeading account={account} />
      <div className="oa-editor-status" role="status">{saving ? '正在保存…' : pushing ? '正在推送…' :
        notice || (dirty ? '有未保存的修改' : base ? platform ? '已保存' : '已保存到微信' : '新建图文')}</div>
      <Space size={8}>
        <Button type="text" aria-pressed={focusMode} disabled={aiBusy || !!aiState?.paragraphs}
          icon={focusMode ? <FullscreenExitOutlined aria-hidden /> : <FullscreenOutlined aria-hidden />}
          onClick={() => setFocusMode(!focusMode)}>{focusMode ? '退出专注' : '专注写作'}</Button>
        {aiState?.external && (aiState.status === 'running' ? <Button size="small" onClick={ai.stop}>停止续写</Button> :
          aiState.message && <span role="status">{aiState.message}</span>)}
        <WorkspaceCredits workspaceId={workspace.tenant_id} name={workspace.name} />
        <Button icon={<EyeOutlined aria-hidden />} onClick={() => setPreview({})}>预览</Button>
        {base && (failure || refreshRequired) && <Button disabled={saving} onClick={() => go('reload')}>重新读取</Button>}
        {platform && canManage && !locked && <Button type={canPushRevision ? 'primary' : 'default'}
          icon={<UploadOutlined aria-hidden />} loading={pushing} disabled={!canPushRevision} onClick={requestPush}>推送到微信</Button>}
        {showPublish && !locked && <Button type={canPublishRevision ? 'primary' : 'default'} icon={<SendOutlined aria-hidden />} disabled={!canPublishRevision}
          onClick={() => setPublish(true)}>发布</Button>}
        <Button type="text" aria-label="关闭编辑页" icon={<CloseOutlined aria-hidden />} onClick={() => go('close')} />
      </Space>
    </header>
    <div className={`oa-editor-columns${focusMode ? ' is-focused' : ''}${showChat ? '' : ' no-chat'}`}>
      <aside className="oa-editor-sidebar">
        <section className="oa-editor-group">
          <div className="oa-group-heading">
            <h2>本组文章 <span>{entries.length} / 8</span></h2>
          </div>
          <div className="oa-editor-articles">{entries.map((item, i) =>
            <div className="oa-editor-row" key={i}>
              <EditorCard path={path} entry={i === index ? entry : item} index={i} active={i === index} onClick={() => go(i)} />
              {canManage && !locked && entries.length > 1 && (platform || i >= (base?.articles.length ?? 0)) &&
                <Button type="text" size="small" disabled={saving || pushing || submitting} icon={<CloseOutlined aria-hidden />}
                  aria-label={`移除第 ${i + 1} 篇`} title={platform ? '移除文章' : '移除未保存的文章'} onClick={() => requestRemove(i)} />}
            </div>)}</div>
          {canManage && !locked && <Button block type="dashed" icon={<PlusOutlined aria-hidden />}
            disabled={readOnly || saving || pushing || entries.length >= 8} onClick={() => go('add')}>新增文章</Button>}
          {creatingCopy && <p className="oa-copy-hint subtle">保存后将生成一组新草稿，原草稿仍可查看。</p>}
        </section>
        {platform && <div className="oa-draft-sync">
          <h2><WechatOutlined aria-hidden />微信草稿箱 <span>{pushed && !dirty ? '已推送' : '未推送'}</span></h2>
          {platformDraft?.last_pushed_at && <span>最近推送 <span>{dateText(platformDraft.last_pushed_at)}</span></span>}
          {wechatState && <span>微信端 <WechatDraftStatus state={wechatState} /></span>}
          {!canPush && canManage && !locked && <p className="subtle">微信草稿权限就绪后即可推送。</p>}
          {platformDraft?.publish_job_id && <Link to={`${path}?view=records&job=${encodeURIComponent(platformDraft.publish_job_id)}`}>查看发布记录</Link>}
          <ExternalLink url={entry.article.article_url}>打开微信文章</ExternalLink>
          {canManage && platformDraft && <Button size="small" onClick={() => setCopy(true)}>复制为新草稿</Button>}
          {canPush && canManage && needsPushReview && <Button size="small" onClick={() => { setResolvedMediaID(''); setResolve(true) }}>核对推送</Button>}
          {platformDraft && ['pushing', 'publishing', 'publish_unknown', 'pending', 'unknown'].includes(wechatState ?? '') &&
            <Button size="small" disabled={saving || pushing} onClick={() => go('reload')}>刷新状态</Button>}
        </div>}
      </aside>
      {showChat && editor && <AiWriting tid={workspace.tenant_id} article={imageKey} path={path} onChatImage={generateChatImage} key={path + generation} editor={editor} ai={ai} locked={aiLocked} platform={platform}
        title={entry.article.title ?? ''} onSettings={applyChatSettings}
        cover={entry.cover || entry.article.cover_asset_id || entry.article.thumb_media_id || coverURL}
        settings={{ digest: entry.article.digest, content_source_url: entry.article.content_source_url, comments: commentSetting(entry.article), has_cover: !!coverURL }}
        caretPopupVisible={caretPopupVisible}
        locateTitle={(from, to) => { title.current?.focus(); title.current?.setSelectionRange(from, to) }}
        onCompose={(request, images, onQuestion, project) => {
          composeSeed.current = { title: entry.article.title, digest: entry.article.digest }
          return ai.start({ ...request, title: entry.article.title }, aiTarget(editor.state), {
            images, onQuestion, makeCover: !coverURL,
            onCover: file => setEntry(previous => previous.cover || previous.article.cover_asset_id || previous.article.thumb_media_id
              ? previous : { ...previous, cover: file }),
          }, false, project)
        }} />}
      <main className="oa-editor-body">
        <div className="oa-editor-paper">
          {cardWarning && <Alert className="oa-editor-alert" type="warning" showIcon title={cardWarning} />}
          {(failure || platformDraft?.push_error) && <Alert className="oa-editor-alert" type="error" showIcon title={failure || platformDraft?.push_error} />}
          <RichText key={generation} heading={heading} path={path} workspaceID={workspace.tenant_id} platform={platform} html={entry.article.content} focused={body} disabled={unsupportedArticle}
            locked={saving || pushing || readOnly || refreshRequired}
            onEditor={setEditor} rewriteTarget={ai.rewriteTarget} onGenerateImage={canGenerateImage ? () => setImagePurpose('body') : undefined}
            onQuickImage={platform && !readOnly && !saving && !pushing && !refreshRequired && !aiBusy ? quickImage : undefined}
            onContinue={aiLocked || aiBusy ? undefined : () => setContinuePrompt('')}
            onChange={value => { if (!saving && !pushing && !readOnly && !refreshRequired) update({ content: value }) }} />
          {plans.filter(plan => plan.purpose === 'body').map(imageCard)}
          {fieldError?.field === 'body' && <p className="oa-inline-error">{fieldError.message}</p>}
        </div>
        <section className="oa-editor-settings" aria-label="发布设置">
          <fieldset disabled={saving || pushing || readOnly || refreshRequired}>
            <div className="oa-settings-cover">
              <CoverPicker key={generation} path={path} cover={coverURL} focused={coverField} disabled={saving || pushing || readOnly || refreshRequired}
                canSelect={canPush} onGenerate={platform ? () => {
                  if (ai.chatting) ai.stop()
                  setImagePurpose('cover')
                } : undefined}
                plan={coverPlan} original={entry.coverOriginal ?? entry.cover ?? entry.article.cover_asset_id}
                onDismiss={() => { if (coverPlan) changeImage(coverPlan.id) }}
                onCrop={(file, coverOriginal) => {
                  if (ai.chatting) ai.stop()
                  if (coverPlan) changeImage(coverPlan.id)
                  setEntry(previous => ({
                    article: { ...previous.article, thumb_media_id: '', thumb_url: '', ...(platform ? { cover_asset_id: '' } : {}) },
                    cover: file, coverOriginal,
                  }))
                  setFieldError(undefined)
                }}
                onSelect={item => {
                  if (ai.chatting) ai.stop()
                  if (coverPlan) changeImage(coverPlan.id)
                  setEntry(previous => ({ article: { ...previous.article, thumb_media_id: item.media_id, thumb_url: '', ...(platform ? { cover_asset_id: '' } : {}) } }))
                  setFieldError(undefined)
                }} />
              {fieldError?.field === 'cover' && <p className="oa-inline-error">{fieldError.message}</p>}
            </div>
            <label className="oa-setting"><span>摘要</span>
              <Input.TextArea aria-label="摘要" placeholder="填写摘要（选填）" value={entry.article.digest ?? ''} rows={2} maxLength={128}
                onChange={event => update({ digest: event.target.value })} /><small>{entry.article.digest?.length ?? 0}/128</small></label>
            <label className="oa-setting"><span>原文</span><Input.TextArea aria-label="阅读原文链接" placeholder="添加原文链接（选填）" ref={source} rows={1} autoSize={{ minRows: 1, maxRows: 3 }} maxLength={1024} value={entry.article.content_source_url ?? ''}
              status={fieldError?.field === 'source' ? 'error' : undefined} onChange={event => update({ content_source_url: event.target.value })} />
              {fieldError?.field === 'source' && <p className="oa-inline-error">{fieldError.message}</p>}</label>
            <div className="oa-setting"><h3 id="oa-comment-label">留言</h3>
              <Radio.Group optionType="button" size="small" aria-labelledby="oa-comment-label" value={commentSetting(entry.article)} onChange={event => {
                const value = event.target.value as CommentSetting
                update(commentFields(value))
              }}>
                <Radio.Button value="off">关闭</Radio.Button>
                <Radio.Button value="all">所有人</Radio.Button>
                <Radio.Button value="fans">仅粉丝</Radio.Button>
              </Radio.Group>
            </div>
          </fieldset>
          {saveButton}
          <ExternalLink url={entry.article.url}>打开微信临时预览</ExternalLink>
        </section>
      </main>
      <aside className="oa-editor-preview">
        <div className="oa-preview-heading"><h2><MobileOutlined aria-hidden /> 实时预览</h2>
          {!layout && <Button type="text" size="small" icon={<FullscreenOutlined aria-hidden />} onClick={() => setPreview({})}>放大</Button>}
        </div>
        {layout ? <AiComparison draft={layout.draft} preview={phonePreview} enlarge={html => setPreview({ html })}
          apply={ai.applyLayout} cancel={ai.dismiss} locked={aiLocked} /> : <div className="oa-preview-screen">{phonePreview()}</div>}
        <RewriteModal ai={ai} locked={aiLocked} />
      </aside>
    </div>
    {caretTarget && aiState && <AiPopup anchor={thinkingAnchor} label="AI 编辑进度" thinking onVisibilityChange={setCaretPopupVisible}>
      <AiThinking line={aiState.thinking} label={aiStageLabel.continue} credit={aiState.credit} stop={ai.stop} />
    </AiPopup>}
    {continuePrompt !== undefined && editor && <Modal open centered title="AI 续写" okText="开始续写" cancelText="取消"
      onCancel={() => setContinuePrompt(undefined)} onOk={() => {
        const { doc, selection } = editor.state
        const target = continuationTarget(doc, Math.min(selection.$to.index(0), doc.childCount - 1))
        setContinuePrompt(undefined)
        void ai.start({ operation: 'continue', title: entry.article.title, instruction: continuePrompt.trim(),
          context_heading: target.heading, blocks: target.blocks }, target, undefined, true)
      }}>
      <Input.TextArea autoFocus aria-label="续写要求" rows={3} placeholder="写下续写要求，留空则沿用上文的语气"
        value={continuePrompt} onChange={e => setContinuePrompt(e.target.value)} />
    </Modal>}
    {preview && <Modal open centered className="oa-expanded-preview" title="手机预览" width={466} onCancel={() => setPreview(undefined)} footer={<Button onClick={() => setPreview(undefined)}>关闭</Button>}>
      {phonePreview(preview.html)}
    </Modal>}
    {imagePurpose && <ImageGeneration path={path} draftID={platformDraft?.id}
      articleID={entry.article.id} purpose={imagePurpose}
      hint={coverPlan?.prompt || entry.article.title || entry.article.image_hint}
      onAdopt={adoptGeneratedImage} onGenerate={generateCover}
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
  const button = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (active) button.current?.scrollIntoView({ block: 'nearest' })
  }, [active])
  return <button ref={button} className="oa-article-select" aria-pressed={active} type="button" onClick={onClick}>
    <ArticleCard path={path} article={entry.article} cover={cover} index={index} />
  </button>
}
