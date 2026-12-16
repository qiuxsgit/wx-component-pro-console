import DOMPurify from 'dompurify'
import { api, type ApiPath } from './api'
import { authorizerPath } from './model'

export type MaterialType = 'image' | 'voice' | 'video' | 'news'
export type View = 'materials' | 'drafts' | 'wechat-drafts' | 'records'
export type CommentSetting = 'off' | 'all' | 'fans'

export interface Article {
  id?: string
  cover_asset_id?: string
  image_hint?: string
  title?: string
  author?: string
  digest?: string
  content?: string
  content_source_url?: string
  thumb_media_id?: string
  thumb_url?: string
  media_id?: string
  url?: string
  article_url?: string
  article_type?: string
  need_open_comment?: number
  only_fans_can_comment?: number
  show_cover_pic?: number
  is_deleted?: boolean | number
  idx?: number
  article_revision?: string
  pic_crop_235_1?: string
  pic_crop_1_1?: string
  cover_info?: { crop_percent_list?: Array<{ ratio: string; x1: string; y1: string; x2: string; y2: string }> }
  image_info?: { image_list?: Array<{ image_media_id?: string }> }
}

export interface ContentItem {
  media_id?: string
  article_id?: string
  name?: string
  title?: string
  description?: string
  update_time?: number
  view_url?: string
  articles?: Article[]
}

export interface Draft extends ContentItem {
  card_warning?: string
  media_id: string
  revision?: string
  articles: Article[]
  platform_draft_id?: string
}

export interface PlatformDraft extends ContentItem {
  id: string
  revision: string
  articles: Article[]
  updated_at?: number
  pushed_revision?: string
  last_pushed_at?: number
  wechat_media_id?: string
  wechat_state?: string
  publish_job_id?: string
  locked?: boolean
  push_error?: string
  failed_article_id?: string
}

export interface Page<T> { items: T[]; total: number }
export interface Capability { available: boolean; reason?: string }
export interface Capabilities { material: Capability; draft: Capability; publish: Capability; ai?: Capability }

export const statusLabels = {
  submitting: '正在提交', processing: '微信处理中', succeeded: '发布成功', failed: '发布失败',
  unknown: '待核对', deleted: '已删除', blocked: '已封禁',
}

export interface PublishJob extends ContentItem {
  id: string
  media_id: string
  platform_draft_id?: string
  articles: Article[]
  status: keyof typeof statusLabels
  publish_id?: string
  msg_data_id?: string
  wechat_status?: number
  submit_code?: number
  submit_message?: string
  failure_reason?: string
  fail_idx?: number[]
  submitted_at: string
  result_confirmed_at?: string
  resolved_at?: string
}

export const contentPath = (tenant: string, appid: string): ApiPath => `${authorizerPath(tenant, appid)}/content`
export const draftEditorPath = (path: ApiPath, mediaID?: string) =>
  `${path}/editor${mediaID ? `?${new URLSearchParams({ media_id: mediaID })}` : ''}`
export const platformDraftEditorPath = (path: ApiPath, id?: string) =>
  `${path}/editor${id ? `?${new URLSearchParams({ draft_id: id })}` : ''}`
export const platformDraftPath = (path: ApiPath, id: string): ApiPath =>
  `${path}/platform-drafts/${encodeURIComponent(id)}`
export const draftAssetURL = (path: ApiPath, id: string) => `/api/v1${path}/draft-assets/${encodeURIComponent(id)}`
export const contentQuery = (path: ApiPath, params: Record<string, string | number>): ApiPath =>
  `${path}?${new URLSearchParams(Object.entries(params).map(([key, value]) => [key, String(value)]))}`

export const wechatDraftStatus: Record<string, { label: string; color?: string }> = {
  draft: { label: '微信草稿' }, pushed: { label: '微信草稿' }, synced: { label: '微信草稿' },
  pushing: { label: '推送中', color: 'processing' }, pending: { label: '待核对', color: 'warning' },
  unknown: { label: '待核对', color: 'warning' }, partial: { label: '内容不一致', color: 'warning' },
  conflict: { label: '微信端有改动', color: 'warning' }, missing: { label: '微信草稿不可用', color: 'warning' },
  publishing: { label: '发布中', color: 'processing' }, published: { label: '已发布', color: 'success' },
  publish_unknown: { label: '发布待核对', color: 'warning' }, publish_failed: { label: '发布失败', color: 'error' },
  failed: { label: '推送失败', color: 'error' },
}

export function safeExternalURL(value?: string) {
  if (!value || !/^https?:\/\//i.test(value)) return undefined
  try { return new URL(value).href } catch { return undefined }
}

export function previewCover(path: ApiPath, article: Article) {
  if (article.cover_asset_id) return draftAssetURL(path, article.cover_asset_id)
  const mediaID = article.thumb_media_id || article.image_info?.image_list?.[0]?.image_media_id
  return safeExternalURL(article.thumb_url) ||
    (mediaID ? `/api/v1${contentQuery(`${path}/materials/file`, { type: 'image', media_id: mediaID })}` : undefined)
}

export function wechatImage(value?: string) {
  const url = safeExternalURL(value)
  if (!url) return undefined
  const host = new URL(url).hostname
  return /^(?:mmbiz\.qpic\.cn|mmbiz\.qlogo\.cn|mmbiz\.weixin\.qq\.com|res\.wx\.qq\.com)$/.test(host) ? url : undefined
}

export function sanitizedArticle(html = '', path?: ApiPath) {
  const clean = DOMPurify.sanitize(html, { USE_PROFILES: { html: true }, ADD_TAGS: ['mp-miniprogram', 'mp-common-profile'],
    FORBID_TAGS: ['style', 'form', 'input', 'button'], RETURN_DOM_FRAGMENT: true })
  if (!clean) return ''
  clean.querySelectorAll<HTMLElement>('[style]').forEach(node => {
    for (const property of Array.from(node.style)) {
      // Removing the implicit border-image reset breaks serialization of the border shorthand.
      if (property.startsWith('border-image-') && node.style.border && node.style.borderImageSource === 'none') continue
      if (!/^(color|background-color|font-(size|style|weight|family)|text-(align|decoration)|line-height|letter-spacing|margin(-[a-z]+)?|padding(-[a-z]+)?|border(-block-start(-color|-style|-width)?|-[a-z]+|-(top|right|bottom|left)-(color|style|width))?|width|height|max-width)$/.test(property) ||
        /url\s*\(|image-set\s*\(|var\s*\(/i.test(node.style.getPropertyValue(property))) node.style.removeProperty(property)
    }
  })
  clean.querySelectorAll('img').forEach(img => {
    const asset = img.dataset.draftAsset
    const source = asset && /^\d+$/.test(asset) && path ? draftAssetURL(path, asset) :
      wechatImage(img.dataset.src) || safeExternalURL(img.getAttribute('src') ?? undefined)
    if (source) img.src = source
    else if (asset) img.removeAttribute('src')
    img.removeAttribute('srcset')
    img.referrerPolicy = 'no-referrer'
    img.loading = 'lazy'
  })
  clean.querySelectorAll('a').forEach(link => {
    link.target = '_blank'
    link.rel = 'noopener noreferrer'
  })
  const wrap = document.createElement('div')
  wrap.append(clean)
  return wrap.innerHTML
}

export function articleSummary(article: Article) {
  if (article.digest) return article.digest
  const body = new DOMParser().parseFromString(article.content || '', 'text/html')
  return body.body.textContent?.trim().slice(0, 100) || ''
}

export function commentSetting(article: Article): CommentSetting {
  return !article.need_open_comment ? 'off' : article.only_fans_can_comment ? 'fans' : 'all'
}

export const commentLabels = { off: '关闭', all: '所有人可评论', fans: '仅粉丝可评论' }
export const dateText = (value?: number | string) => value ? new Date(typeof value === 'number' ? value * 1000 : value).toLocaleString('zh-CN', { hour12: false }) : '—'

export async function uploadContentFile(path: ApiPath, file: File, kind?: MaterialType, title?: string, description?: string) {
  const body = new FormData()
  body.set('file', file)
  if (kind) body.set('type', kind)
  if (title) body.set('title', title)
  if (description) body.set('description', description)
  return api<{ media_id?: string; view_url?: string; url?: string }>(kind ? `${path}/materials` : `${path}/article-images`, { method: 'POST', body })
}

export function uploadDraftAsset(path: ApiPath, file: File) {
  const body = new FormData()
  body.set('file', file)
  return api<{ id: string }>(`${path}/draft-assets`, { method: 'POST', body })
}

export function notifyContent(path: ApiPath, view: View) {
  if (!('BroadcastChannel' in window)) return
  const channel = new BroadcastChannel(path)
  channel.postMessage(view)
  channel.close()
}

export function watchContent(path: ApiPath, refresh: (view: View) => void) {
  if (!('BroadcastChannel' in window)) return () => {}
  const channel = new BroadcastChannel(path)
  channel.onmessage = (message: MessageEvent<View>) => refresh(message.data)
  return () => channel.close()
}
