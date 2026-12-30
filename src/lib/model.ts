import type { ApiPath } from './api'

export interface Account { account_id: string; phone: string; has_password: boolean; nickname?: string }
export type Role = 'owner' | 'admin' | 'user'
export const roleLabels: Record<Role, string> = { owner: '所有者', admin: '管理员', user: '普通成员' }

export interface Workspace { tenant_id: string; name: string; status: number; role: Role; identifier?: string; remark?: string }
export interface WorkspaceDetail extends Workspace { permissions: string[] }
export function canManageAccounts(workspace: WorkspaceDetail, permission: 'mp.registration.manage' | 'open_account.manage' | 'access_key.manage') {
  return workspace.role === 'owner' || (workspace.role === 'admin' && workspace.permissions.includes(permission))
}

export interface Invitation { id: string; tenant_id: string; tenant_name: string; role: Role; status: number; expires_at: string }
export interface WeChatAccount {
  appid: string
  account_type: number
  service_type?: number | null
  nick_name: string
  head_img: string
  auth_status: number
}
export type WeChatAccountKind = '小程序' | '公众号' | '服务号' | '公众号类'

export const workspacePath = (id: string): ApiPath => `/tenants/${encodeURIComponent(id)}`
export const authorizerPath = (id: string, appid: string): ApiPath => `${workspacePath(id)}/authorizers/${encodeURIComponent(appid)}`
export const workspaceHome = (id: string) => `${workspacePath(id)}/workbench`

export function wechatType(account: WeChatAccount): WeChatAccountKind {
  if (account.account_type === 2) return '小程序'
  if (account.service_type === 2) return '服务号'
  if (account.service_type === 0 || account.service_type === 1) return '公众号'
  return '公众号类'
}
