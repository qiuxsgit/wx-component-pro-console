import DOMPurify from 'dompurify'
import { api, type ApiPath } from './api'
import { authorizerPath } from './model'

export type MaterialType = 'image' | 'voice' | 'video' | 'news'
export type View = 'materials' | 'drafts' | 'records'
export type CommentSetting = 'off' | 'all' | 'fans'

export interface Article {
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
  media_id: string
  revision?: string
  articles: Article[]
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
export const contentQuery = (path: ApiPath, params: Record<string, string | number>): ApiPath =>
  `${path}?${new URLSearchParams(Object.entries(params).map(([key, value]) => [key, String(value)]))}`

export function safeExternalURL(value?: string) {
  if (!value || !/^https?:\/\//i.test(value)) return undefined
  try { return new URL(value).href } catch { return undefined }
}

export function previewCover(path: ApiPath, article: Article) {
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

export function sanitizedArticle(html = '') {
  const clean = DOMPurify.sanitize(html, { USE_PROFILES: { html: true }, FORBID_TAGS: ['style', 'form', 'input', 'button'], RETURN_DOM_FRAGMENT: true })
  if (!clean) return ''
  clean.querySelectorAll<HTMLElement>('[style]').forEach(node => {
    for (const property of Array.from(node.style)) {
      if (!/^(color|background-color|font-(size|style|weight|family)|text-(align|decoration)|line-height|letter-spacing|margin(-[a-z]+)?|padding(-[a-z]+)?|border(-[a-z]+)?|width|height|max-width)$/.test(property) ||
        /url\s*\(|image-set\s*\(|var\s*\(/i.test(node.style.getPropertyValue(property))) node.style.removeProperty(property)
    }
  })
  clean.querySelectorAll('img').forEach(img => {
    const source = wechatImage(img.dataset.src) || safeExternalURL(img.getAttribute('src') ?? undefined)
    if (source) img.src = source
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
