import { api } from './api'
import { workspacePath } from './model'

export interface AuthorizationReturn { tid: string; state: string; code: string }

export function captureAuthorization(url: URL, replace: (path: string) => void): AuthorizationReturn | undefined {
  const route = /^\/tenants\/(\d+)\/authorizers\/return\/?$/.exec(url.pathname)
  if (!route || !url.search) return
  const state = url.searchParams.get('state')
  const code = url.searchParams.get('auth_code')
  replace(url.pathname)
  if (state && code) return { tid: route[1], state, code }
}

let claim: { callback: AuthorizationReturn; promise: Promise<{ appid: string }> } | undefined

export function claimAuthorization(callback: AuthorizationReturn) {
  if (claim?.callback.tid === callback.tid && claim.callback.state === callback.state) return claim.promise
  const promise = api<{ appid: string }>(`${workspacePath(callback.tid)}/authorizers/claim`, {
    method: 'POST', body: { state: callback.state, auth_code: callback.code },
  })
  claim = { callback, promise }
  return promise
}
