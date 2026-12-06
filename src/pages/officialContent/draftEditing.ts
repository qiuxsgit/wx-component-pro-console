import type { Article } from '../../lib/officialContent'

export interface DraftEntry {
  article: Article
  cover?: File
  uploadedId?: string
}

const fields = ['title', 'author', 'digest', 'content', 'content_source_url', 'thumb_media_id', 'need_open_comment', 'only_fans_can_comment'] as const
type EditFields = Pick<Article, typeof fields[number]>

export function editFields(article: Article, base: Article = {}): EditFields {
  return Object.fromEntries(fields.filter(field => article[field] !== undefined && article[field] !== base[field]).map(field => [field, article[field]]))
}

export function stageArticle(entries: DraftEntry[], index: number, current: DraftEntry): DraftEntry[] {
  return entries.map((entry, i) => i === index ? current : entry)
}

export function targetDraftSave(mediaID: string | undefined, originalCount: number, count: number) {
  if (!mediaID) return 'create'
  return count > originalCount ? 'copy' : 'update'
}

export function hasUnsupportedBody(body?: string) {
  if (!body) return false
  const doc = new DOMParser().parseFromString(body, 'text/html')
  return Array.from(doc.body.querySelectorAll('*')).some(node => {
    if (!node.matches('p,div,span,br,b,strong,i,em,u,s,strike,a,ul,ol,li,blockquote,h1,h2,h3,h4,h5,h6,hr,img,code,pre')) return true
    const style = node.getAttribute('style')?.trim()
    return !!style && !(node.matches('p,h1,h2,h3,h4,h5,h6') && /^text-align\s*:\s*(left|right|center|justify)\s*;?$/i.test(style))
  })
}
