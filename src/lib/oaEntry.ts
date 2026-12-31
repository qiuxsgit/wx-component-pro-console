const pages = [
  'overview', 'access-keys', 'docs', 'menu', 'mini-links', 'auto-reply', 'subscription-notices', 'template-messages', 'editor', 'fans', 'analytics',
  'content/drafts', 'content/wechat-drafts', 'content/materials', 'content/records', 'content/settings',
] as const
type Page = typeof pages[number]
const workspacePages = ['workspace', 'workspace/topics', 'workspace/calendar'] as const
type OATarget = { tid: string; appid: string; page: Page; query?: string }
  | { tid: string; appid?: never; page: typeof workspacePages[number]; query?: never }

export const oaConfigHint = '公众号工作台尚未启用。请联系管理员检查公众号接入配置、微信工作台和公众号工作台地址。'

function validID(value: string) {
  return /^[1-9][0-9]{0,18}$/.test(value) && (value.length < 19 || value <= '9223372036854775807')
}

export function oaQuery(page: OATarget['page'], search = '') {
  const params = new URLSearchParams(search)
  const unique = (key: string) => params.getAll(key).length === 1 ? params.get(key)! : ''
  const result = new URLSearchParams()
  if (page === 'content/records') {
    const job = unique('job')
    if (validID(job)) result.set('job', job)
  } else if (page === 'editor') {
    const draft = unique('draft_id')
    const media = unique('media_id')
    if (validID(draft)) {
      result.set('draft_id', draft)
      const push = unique('mcp_push')
      const revision = unique('mcp_revision')
      if (!params.has('media_id') && /^[A-Za-z0-9_-]{1,128}$/.test(push) && validID(revision)) {
        result.set('mcp_push', push)
        result.set('mcp_revision', revision)
      }
    } else if (/^[A-Za-z0-9_-]{1,256}$/.test(media)) result.set('media_id', media)
  }
  return result.size ? '?' + result.toString() : ''
}

export function readOAEntry(search: string): (OATarget & { state?: string; challenge?: string }) | null {
  const params = new URLSearchParams(search)
  const tid = params.get('tid') ?? ''
  if (!validID(tid) || params.getAll('tid').length !== 1 || params.getAll('page').length !== 1) return null
  const requested = params.get('page')
  const workspace = workspacePages.find(value => value === requested)
  let target: OATarget
  if (workspace) {
    if (params.has('appid')) return null
    target = { tid, page: workspace }
  } else {
    const page = pages.find(value => value === requested)
    const appid = params.get('appid') ?? ''
    if (!page || params.getAll('appid').length !== 1 || !/^[A-Za-z0-9_-]{1,32}$/.test(appid)) return null
    target = { tid, appid, page }
    if (params.size > 3 && !params.has('state') && !params.has('challenge')) {
      const query = oaQuery(page, search)
      if (params.size !== 3 + new URLSearchParams(query).size) return null
      return { ...target, query }
    }
  }
  const size = workspace ? 2 : 3
  if (params.size === size) return target
  const state = params.get('state') ?? ''
  const challenge = params.get('challenge') ?? ''
  if (params.size !== size + 2 || !/^[a-f0-9]{64}$/.test(state) || !/^[a-f0-9]{64}$/.test(challenge)) return null
  return { ...target, state, challenge }
}

export function oaEntryPath({ tid, appid, page, query }: OATarget): string {
  const params = new URLSearchParams(appid ? { tid, appid, page } : { tid, page })
  new URLSearchParams(oaQuery(page, query)).forEach((value, key) => params.set(key, value))
  return `/oa-entry?${params}`
}
