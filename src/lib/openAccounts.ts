import { useEffect } from 'react'
import { api } from './api'
import { watchAuthorization } from './authorization'
import { authorizerPath, wechatType, workspacePath, type WeChatAccount } from './model'
import { useRequest } from './useRequest'

export interface OpenGroup {
  id: string
  name: string
  open_appid: string
  source: 'created' | 'discovered' | 'manual'
  checked_at: string
}
export type BindingAction =
  | { action: 'refresh' }
  | { action: 'create'; name?: string }
  | { action: 'bind'; open_appid: string }
  | { action: 'unbind'; open_appid: string; confirm_appid: string }
export interface BindingResult {
  appid: string
  state: 'unmanaged' | 'pending' | 'bound' | 'unbound'
  open_appid: string
}
export interface OpenAccountRow extends BindingResult {
  name: string
  head_img: string
  principal_name: string
  account_type: number
  service_type: number
  checked_at: string | null
  check_failed: boolean
  allowed: boolean
  actions: (BindingAction['action'] | 'reauthorize')[]
}
export interface OpenAccountsData { groups: OpenGroup[]; accounts: OpenAccountRow[] }

export const openAccountsPath = (tid: string) => `${workspacePath(tid)}/open-accounts` as const
export const loadOpenAccounts = (tid: string) => api<OpenAccountsData>(openAccountsPath(tid))
export function changeBinding(tid: string, appid: string, { action, ...body }: BindingAction) {
  return api<BindingResult>(`${authorizerPath(tid, appid)}/open-account/${action}`, { method: 'POST', body })
}
export function renameOpenAccount(tid: string, id: string, name: string) {
  return api<void>(`${openAccountsPath(tid)}/${encodeURIComponent(id)}`, { method: 'PUT', body: { name } })
}

export function deleteOpenAccount(tid: string, id: string) {
  return api<void>(`${openAccountsPath(tid)}/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export function useOpenAccounts(tid: string) {
  const [result, reload] = useRequest<OpenAccountsData>(openAccountsPath(tid))
  useEffect(() => watchAuthorization(tid, reload), [tid, reload])
  return [result, reload] as const
}

export const sourceLabels = { created: '工作台注册', discovered: '同步发现', manual: '手动接入' }
export const checkedTime = (time: string | null) => time ? new Date(time).toLocaleString('zh-CN') : '—'
export const missingPermission = (row: OpenAccountRow) => row.allowed === false || row.actions.includes('reauthorize')
export function relationship(row: OpenAccountRow) {
  if (missingPermission(row)) return '缺少权限'
  return { unmanaged: '尚未核实', pending: '待核实', bound: '已绑定', unbound: '未绑定' }[row.state]
}
export function asWeChatAccount(row: OpenAccountRow): WeChatAccount {
  return { ...row, nick_name: row.name, auth_status: 1 }
}
export const accountType = (row: OpenAccountRow) => wechatType(asWeChatAccount(row))
export const members = (group: OpenGroup, accounts: OpenAccountRow[]) =>
  accounts.filter(a => a.state === 'bound' && a.open_appid === group.open_appid)
