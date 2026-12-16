import { api } from './api'
import { authorizerPath, workspacePath, type WeChatAccountKind } from './model'

export interface AuthorizationReturn { tid: string; state: string; code: string }

export function authorizationType(kind: WeChatAccountKind): 1 | 2 {
  return kind === '小程序' ? 2 : 1
}

const authorizationChannel = (id: string) => new BroadcastChannel(`wechat-authorization:${id}`)

export async function syncWeChatProfile(tid: string, appid: string) {
  await api(`${authorizerPath(tid, appid)}/profile/refresh`, { method: 'POST' })
  notifyAuthorized(tid, appid)
}

export function notifyAuthorized(tid: string, appid?: string, registrationAttemptID?: string) {
  const channel = authorizationChannel(tid)
  channel.postMessage({ type: 'authorized', appid, registrationAttemptID })
  channel.close()
}

export function watchAuthorization(tid: string, onAuthorized: (appid?: string) => void) {
  const channel = authorizationChannel(tid)
  const registrations = new Set<string>()
  channel.onmessage = ({ data }) => {
    if (data === 'authorized') onAuthorized()
    else if (data?.type === 'authorized') {
      const id = data.registrationAttemptID
      if (typeof id === 'string') {
        if (registrations.has(id)) return
        registrations.add(id)
      }
      onAuthorized(data.appid)
    }
  }
  return () => channel.close()
}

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
  }).then(result => {
    notifyAuthorized(callback.tid, result.appid)
    return result
  })
  claim = { callback, promise }
  return promise
}
