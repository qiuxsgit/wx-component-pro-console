import type { ApiPath } from './api'
import { workspacePath } from './model'

export interface CreditBalance {
  available: string
  frozen: string
  charged: string
  settlement_retry_after_ms: number
}

export type CreditFilter = '' | 'gain' | 'spend'

export interface CreditCursor {
  id: string
  recorded_at: number
}

export interface CreditEntry extends CreditCursor {
  kind: 'adjust' | 'run'
  operation: string
  change: string
  available_after: string
}

export interface CreditLedger {
  items: CreditEntry[]
  total: number
  next: CreditCursor | null
}

export type CreditActivity = 'started' | 'finished' | 'aborted'

export function creditBalancePath(workspaceId: string): ApiPath {
  return `${workspacePath(workspaceId)}/ai-credits/balance`
}

export function creditLedgerPath(workspaceId: string, filter: CreditFilter, before?: CreditCursor): ApiPath {
  const path = `${workspacePath(workspaceId)}/ai-credits/ledger` as const
  const query = new URLSearchParams()
  if (filter) query.set('filter', filter)
  if (before) {
    query.set('before_id', before.id)
    query.set('before_at', String(before.recorded_at))
  }
  return query.size ? `${path}?${query}` : path
}

const pointNumber = new Intl.NumberFormat('zh-CN')

export function formatCredits(points: string) {
  return pointNumber.format(BigInt(points))
}

export function formatCreditChange(points: string) {
  return (points[0] !== '-' && points !== '0' ? '+' : '') + formatCredits(points)
}

export function notifyWorkspaceCredits(workspaceId: string, activity: CreditActivity) {
  const topic = creditBalancePath(workspaceId)
  if (typeof BroadcastChannel === 'function') {
    const channel = new BroadcastChannel(topic)
    channel.postMessage(activity)
    channel.close()
    return
  }
  window.dispatchEvent(new CustomEvent(topic, { detail: activity }))
}

export function watchWorkspaceCredits(workspaceId: string, refresh: (activity: CreditActivity) => void) {
  const topic = creditBalancePath(workspaceId)
  if (typeof BroadcastChannel === 'function') {
    const channel = new BroadcastChannel(topic)
    channel.onmessage = (event: MessageEvent<CreditActivity>) => refresh(event.data)
    return () => channel.close()
  }
  const listener = (event: Event) => refresh((event as CustomEvent<CreditActivity>).detail)
  window.addEventListener(topic, listener)
  return () => window.removeEventListener(topic, listener)
}
