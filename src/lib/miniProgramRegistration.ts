import { api } from './api'
import { notifyAuthorized } from './authorization'
import { workspacePath } from './model'

export interface RegistrationSource {
  appid: string
  nick_name: string
  service_type: number
}

export type RegistrationKind = 'enterprise' | 'personal' | 'official'
export interface RegistrationAttempt {
  id: string
  kind: RegistrationKind
  source_appid?: string
  actor_name: string
  authorize_url?: string
  can_resume?: boolean
  events?: { created_at: string; actor_name: string; message: string }[]
  source_name: string
  status: 'awaiting_confirmation' | 'processing' | 'succeeded' | 'partial' | 'failed' | 'expired' | 'cancelled' | 'unknown'
  verification: 'unknown' | 'unverified' | 'verified'
  created_at: string
  expires_at: string
  appid?: string
  recovery?: 'authorize_existing' | 'contact_platform'
  message?: string
  request_id?: string
}

export interface RegistrationReturn {
  tid: string
  id: string
  state: string
  ticket: string
}

export interface RegistrationConflict {
  kind: 'active' | 'review_required'
  attempt_id: string
  own_attempt?: boolean
}

export type RegistrationStart = { attempt: RegistrationAttempt; url?: string } | { conflict: RegistrationConflict }
export interface RegistrationPageData { items: RegistrationAttempt[]; total: number }

export const registrationAttemptsPath = (tid: string) => `${workspacePath(tid)}/mini-program-registrations` as const
export const registrationPagePath = (tid: string) => `${workspacePath(tid)}/mini-program-registration` as const
export const registrationResultPath = (tid: string, id: string) => `${registrationPagePath(tid)}/${encodeURIComponent(id)}` as const

export const registrationPageSize = 10
export function registrationHistoryPath(tid: string, page: number, filters: { keyword: string; kind: string; status: string }) {
  const query = new URLSearchParams({ limit: String(registrationPageSize), offset: String((page - 1) * registrationPageSize) })
  for (const [key, value] of Object.entries(filters)) {
    if (value.trim()) query.set(key, value.trim())
  }
  return `${registrationAttemptsPath(tid)}?${query}` as const
}

export function captureRegistrationReturn(url: URL, replace: (path: string) => void): RegistrationReturn | undefined {
  const match = /^\/tenants\/([1-9]\d*)\/mini-program-registration\/([1-9]\d*)\/?$/.exec(url.pathname)
  if (!match || !url.search) return
  const state = url.searchParams.get('state')
  const ticket = url.searchParams.get('ticket')
  replace(url.pathname)
  if (state && ticket) return { tid: match[1], id: match[2], state, ticket }
}

export function registrationPending(attempt: RegistrationAttempt) {
  return attempt.status === 'awaiting_confirmation' || attempt.status === 'processing'
}

export function announceRegistration(tid: string, attempt: RegistrationAttempt) {
  if (attempt.status === 'succeeded' && attempt.appid) notifyAuthorized(tid, attempt.appid, attempt.id)
}

let confirmation: { callback: RegistrationReturn; promise: Promise<RegistrationAttempt> } | undefined

export function confirmRegistration(callback: RegistrationReturn, retry = false) {
  if (!retry && confirmation) {
    const previous = confirmation.callback
    if (previous.tid === callback.tid && previous.id === callback.id && previous.state === callback.state) {
      return confirmation.promise
    }
  }
  const promise = api<RegistrationAttempt>(`${registrationAttemptsPath(callback.tid)}/${callback.id}/confirm`, {
    method: 'POST', body: { state: callback.state, ticket: callback.ticket },
  }).then(attempt => {
    announceRegistration(callback.tid, attempt)
    return attempt
  })
  confirmation = { callback, promise }
  return promise
}
