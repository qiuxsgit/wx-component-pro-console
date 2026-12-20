type Page = 'overview' | 'access-keys' | 'docs'
export type OATarget = { tid: string; appid: string; page: Page }

export function readOAEntry(search: string): (OATarget & { state?: string; challenge?: string }) | null {
  const params = new URLSearchParams(search)
  if (['tid', 'appid', 'page'].some(key => params.getAll(key).length !== 1)) return null
  const tid = params.get('tid') ?? ''
  const appid = params.get('appid') ?? ''
  const page = params.get('page')
  if (!/^[1-9][0-9]{0,18}$/.test(tid) || (tid.length === 19 && tid > '9223372036854775807') || !/^[A-Za-z0-9_-]{1,32}$/.test(appid)) return null
  if (page !== 'overview' && page !== 'access-keys' && page !== 'docs') return null
  if (params.size === 3) return { tid, appid, page }
  const state = params.get('state') ?? ''
  const challenge = params.get('challenge') ?? ''
  if (params.size !== 5 || !/^[a-f0-9]{64}$/.test(state) || !/^[a-f0-9]{64}$/.test(challenge)) return null
  return { tid, appid, page, state, challenge }
}

export function oaEntryPath({ tid, appid, page }: OATarget): string {
  return `/oa-entry?${new URLSearchParams({ tid, appid, page })}`
}

export function oaPagePath({ tid, appid, page }: OATarget): string {
  const path = `/oa/tenants/${tid}/authorizers/${appid}`
  return page === 'overview' ? path : `${path}/${page}`
}
