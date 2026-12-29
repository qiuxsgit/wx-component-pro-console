import type { ApiPath } from './api'
import { workspacePath, type WorkspaceDetail } from './model'

export function analyticsAccess(workspace: WorkspaceDetail) {
  const owner = workspace.role === 'owner'
  const can = (key: string) => owner || workspace.permissions.includes(key)
  const mp = can('mp.analytics.view'), oa = can('oa.analytics.view'), ads = can('mp.ad_revenue.view')
  return { owner, mp, oa, ads, projects: can('project.read'), visible: mp || oa || ads }
}

export type Kind = 'mp' | 'oa'
export type Scope = { tid: string; project_id: string; appid: string; days: number; end: string; revision: number; keepData?: boolean; kind?: Kind; scope?: 'ads' | 'publisher' }
export type Params = Record<string, number | string | undefined>
export type Value = number | null | undefined
export interface Point {
  date: string
  previous_date: string
  value: Value
  previous: Value
}
export interface Item {
  id: string
  name: string
  appid: string
  kind: Kind | 'ads'
  title?: string
  description?: string
  rule: string
  state?: string
  message?: string
  labels?: Record<string, string>
  values?: Record<string, Value>
}
export interface Report {
  state: 'ok' | 'empty' | 'partial' | 'delayed' | 'blocked' | 'error'
  message?: string
  end?: string
  queried?: number
  covered?: number
  blocked?: number
  total?: number
  updated_at?: string
  running?: boolean
  value?: Value
  previous?: Value
  change?: Value
  items?: Item[]
  points?: Point[]
}

export function analyticsPath(scope: Scope, endpoint: string, params?: Params): ApiPath {
  const { tid, project_id, appid, days, end, kind } = scope
  const period = endpoint.startsWith('ads/settlement-totals/') || endpoint === 'ads/inventory' ? {} : { days, end }
  if (scope.scope === 'publisher') endpoint = endpoint.replace(/^ads\//, 'publisher/')
  const query = new URLSearchParams()
  const scopeName = endpoint.startsWith('sync') ? scope.scope : undefined
  for (const [key, value] of Object.entries({ project_id, appid, ...period, kind, scope: scopeName, ...params })) {
    if (value !== undefined && value !== '') query.set(key, String(value))
  }
  return `${workspacePath(tid)}/analytics/${endpoint}?${query}`
}

export const yesterday = () => new Date(Date.now() - 16 * 3600000).toISOString().slice(0, 10)
export function period({ end, days }: Scope, previous = false) {
  const offset = previous ? days : 0
  const date = (n: number) => new Date(Date.parse(end) - (offset + n) * 86400000).toISOString().slice(5, 10).replace('-', '/')
  return date(days - 1) + ' – ' + date(0)
}

export const metricTitles: Record<string, string> = {
  mp_visit_uv_daily_avg: '日均访问人数', mp_visit_pv: '访问次数', mp_visit_uv_new: '新增用户', mp_session_cnt: '打开次数',
  oa_read_daily_avg: '日均阅读人数', oa_share_daily_avg: '日均分享人数', oa_new_user: '新增关注', oa_cancel_user: '取消关注',
  income: '广告分账收入', exposure: '曝光量', ecpm: '千次曝光收益', ctr: '点击率',
}

export const number = (value: Value, digits = 0) => value == null ? '—' : value.toLocaleString('zh-CN', { maximumFractionDigits: digits })
export const money = (value: Value, digits = 2) => value == null ? '—' : '¥' + value.toLocaleString('zh-CN', { minimumFractionDigits: digits, maximumFractionDigits: digits })
export const percent = (value: Value) => value == null ? '—' : number(value, 2) + '%'
export const format = (metric: string, value: Value) =>
  metric === 'income' || metric === 'ecpm' ? money(value) : metric === 'ctr' ? percent(value) : number(value)
