import type { Article, PlatformDraft } from '../../lib/officialContent'
import { inlineStyleAllowed } from './articleTypography'
import { cardSelector, readCard } from '../../lib/articleCards'

export interface DraftEntry {
  article: Article
  cover?: File
  coverOriginal?: File
  uploadedId?: string
}

const fields = ['title', 'author', 'digest', 'content', 'content_source_url', 'thumb_media_id', 'cover_asset_id', 'image_hint', 'need_open_comment', 'only_fans_can_comment'] as const
type EditFields = Pick<Article, typeof fields[number]>

export function editFields(article: Article, base: Article = {}): EditFields {
  return Object.fromEntries(fields.filter(field => article[field] !== undefined && article[field] !== base[field]).map(field => [field, article[field]]))
}

export function stageArticle(entries: DraftEntry[], index: number, current: DraftEntry): DraftEntry[] {
  return entries.map((entry, i) => i === index ? current : entry)
}

export function platformArticleInput(item: DraftEntry): Article {
  const { id, article_type } = item.article
  const article: Article = { ...editFields(item.article), ...(id ? { id } : {}), ...(article_type ? { article_type } : {}) }
  if (item.uploadedId) article.cover_asset_id = item.uploadedId
  if (article.content_source_url) article.content_source_url = article.content_source_url.trim()
  if (article.content?.includes('data-draft-asset')) {
    const doc = new DOMParser().parseFromString(article.content, 'text/html')
    doc.querySelectorAll('img[data-draft-asset]').forEach(image => image.removeAttribute('src'))
    article.content = doc.body.innerHTML
  }
  return article
}

export function platformDraftState(draft?: PlatformDraft) {
  return {
    pushed: !!draft?.pushed_revision && draft.pushed_revision === draft.revision,
    locked: !!draft?.locked || ['publishing', 'publish_unknown', 'published'].includes(draft?.wechat_state ?? ''),
  }
}

export function selectedDraftArticles(articles: readonly Article[], selected?: readonly string[], key: (article: Article, index: number) => string = article => article.id ?? '') {
  const keys = articles.map(key).filter(Boolean)
  return selected === undefined ? keys : keys.filter(id => selected.includes(id))
}

export function targetDraftSave(mediaID: string | undefined, originalCount: number, count: number) {
  if (!mediaID) return 'create'
  return count > originalCount ? 'copy' : 'update'
}

export function hasUnsupportedBody(body?: string, platform = false) {
  if (!body) return false
  const doc = new DOMParser().parseFromString(body, 'text/html')
  return Array.from(doc.body.querySelectorAll('*')).some(node => {
    if (node.matches(cardSelector)) {
      const card = readCard(node)
      return !card || (!platform && !!card.asset)
    }
    if (!node.matches('p,div,span,br,b,strong,i,em,u,s,strike,a,ul,ol,li,blockquote,h1,h2,h3,h4,h5,h6,hr,img,code,pre')) return true
    const style = node.getAttribute('style')?.trim()
    if (!style) return false
    if (platform && node instanceof HTMLElement) {
      // CSSOM enumerates the individual sides of a shorthand, even for a single border or padding.
      for (const name of ['border', 'border-left', 'border-bottom', 'padding']) {
        const value = node.style.getPropertyValue(name)
        if (value && inlineStyleAllowed(node.localName, name, value)) node.style.removeProperty(name)
      }
      return Array.from(node.style).some(property => !inlineStyleAllowed(node.localName, property, node.style.getPropertyValue(property).trim()))
    }
    return !(node.matches('p,h1,h2,h3,h4,h5,h6') && /^text-align\s*:\s*(left|right|center|justify)\s*;?$/i.test(style))
  })
}
