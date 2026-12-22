type Operation = 'content' | 'menu' | 'auto-reply' | 'editor' | 'fans' | 'analytics'
type Page = 'overview' | 'access-keys' | 'docs' | Operation
export type OATarget = { tid: string; appid: string; page: Page; query?: string }

export function isOAOperation(page: string | null): page is Operation {
  return page === 'content' || page === 'menu' || page === 'auto-reply' || page === 'editor' || page === 'fans' || page === 'analytics'
}

function validID(value: string) {
  return /^[1-9][0-9]{0,18}$/.test(value) && (value.length < 19 || value <= '9223372036854775807')
}

export function oaQuery(page: Page, search = '') {
  const params = new URLSearchParams(search)
  const unique = (key: string) => params.getAll(key).length === 1 ? params.get(key)! : ''
  const result = new URLSearchParams()
  if (page === 'content') {
    const view = unique('view')
    if (['drafts', 'wechat-drafts', 'records', 'materials', 'settings'].includes(view)) result.set('view', view)
    const job = unique('job')
    if (view === 'records' && validID(job)) result.set('job', job)
  } else if (page === 'editor') {
    const draft = unique('draft_id')
    const media = unique('media_id')
    if (validID(draft)) result.set('draft_id', draft)
    else if (/^[A-Za-z0-9_-]{1,256}$/.test(media)) result.set('media_id', media)
  }
  return result.size ? '?' + result.toString() : ''
}

export function readOAEntry(search: string): (OATarget & { state?: string; challenge?: string }) | null {
  const params = new URLSearchParams(search)
  if (['tid', 'appid', 'page'].some(key => params.getAll(key).length !== 1)) return null
  const tid = params.get('tid') ?? ''
  const appid = params.get('appid') ?? ''
  const page = params.get('page')
  if (!validID(tid) || !/^[A-Za-z0-9_-]{1,32}$/.test(appid)) return null
  if (page !== 'overview' && page !== 'access-keys' && page !== 'docs' && !isOAOperation(page)) return null
  if (params.size === 3) return { tid, appid, page }
  if (!params.has('state') && !params.has('challenge')) {
    const query = oaQuery(page, search)
    if (params.size !== 3 + new URLSearchParams(query).size) return null
    return { tid, appid, page, query }
  }
  const state = params.get('state') ?? ''
  const challenge = params.get('challenge') ?? ''
  if (params.size !== 5 || !/^[a-f0-9]{64}$/.test(state) || !/^[a-f0-9]{64}$/.test(challenge)) return null
  return { tid, appid, page, state, challenge }
}

export function oaEntryPath({ tid, appid, page, query }: OATarget): string {
  const params = new URLSearchParams({ tid, appid, page })
  new URLSearchParams(oaQuery(page, query)).forEach((value, key) => params.set(key, value))
  return `/oa-entry?${params}`
}

export function oaPagePath({ tid, appid, page, query }: OATarget): string {
  const path = `/oa/tenants/${tid}/authorizers/${appid}`
  return page === 'overview' ? path : `${path}/${page}${oaQuery(page, query)}`
}
