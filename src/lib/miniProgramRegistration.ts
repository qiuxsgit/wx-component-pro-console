import { api } from './api'
import { notifyAuthorized } from './authorization'
import { workspacePath } from './model'

export interface RegistrationSource {
  appid: string
  nick_name: string
  service_type: number
}

export interface RegistrationAttempt {
  id: string
  source_appid: string
  source_name: string
  status: 'awaiting_confirmation' | 'processing' | 'succeeded' | 'partial' | 'failed' | 'expired' | 'cancelled' | 'unknown'
  verification: 'unknown' | 'unverified' | 'verified'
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

export type RegistrationStart = { attempt: RegistrationAttempt; url: string } | { conflict: RegistrationConflict }

export const registrationAttemptsPath = (tid: string) => `${workspacePath(tid)}/mini-program-registrations` as const
export const registrationResultPath = (tid: string, id: string) => `${workspacePath(tid)}/mini-program-registration/${encodeURIComponent(id)}` as const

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

export function registrationNeedsAttention(attempt?: RegistrationAttempt | null) {
  return !!attempt && (registrationPending(attempt) || attempt.status === 'partial' || attempt.status === 'unknown')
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
