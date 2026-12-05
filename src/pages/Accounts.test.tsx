import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, expect, it, vi } from 'vitest'
import type { WorkspaceDetail } from '../lib/model'
import { AccountDetail } from './Accounts'

const { read, settings } = vi.hoisted(() => ({ read: vi.fn(), settings: { effective: true } }))
vi.mock('../lib/useRequest', () => ({ useRequest: read }))

beforeEach(() => {
  settings.effective = true
  read.mockReset().mockImplementation((request: string | null) => {
    const path = request?.split('?')[0]
    const accountType = path?.includes('/wx-mini') ? 2 : path?.includes('/wx-official') ? 1 : 0
    let data: unknown = { appid: path?.split('/').at(-1), account_type: accountType, auth_status: 1 }
    if (path?.endsWith('/funcinfo')) data = { func_ids: accountType === 2 ? [17, 195] : [1, 17] }
    if (path?.endsWith('/domain')) {
      const empty = { requestdomain: [], wsrequestdomain: [], uploaddomain: [], downloaddomain: [] }
      data = { configured: { ...empty, requestdomain: ['https://api.example.test'] }, effective: settings.effective ? empty : null }
    }
    if (path?.endsWith('/privacy')) data = { owner_setting: { contact_email: 'privacy@example.test' }, setting_list: [], privacy_list: [] }
    if (path?.endsWith('/slots')) data = { trial: null, auditing: null, approved: null, released: null }
    if (path?.endsWith('/versions')) data = { items: [], total: 0 }
    if (path?.endsWith('/audits')) data = { items: [
      { id: '5', audit_id: '9007199254740993', stage: 'released', user_version: '2.7.9', user_desc: '', audit_reason: '', audited_at: null },
      { id: '6', audit_id: '9007199254740995', stage: 'auditing', user_version: '3.0.0', user_desc: '', audit_reason: '',
        audited_at: '2022-01-01T00:00:00Z', note: '审核已由管理员撤回' },
    ], total: 2 }
    return [{ status: 'success', data }, () => {}]
  })
})

const workspace: WorkspaceDetail = { tenant_id: '100', name: '示例工作空间', status: 1, permissions: [], role: 'user' }

function renderDetail(appid: string, detail = 'permissions') {
  return renderToStaticMarkup(<MemoryRouter initialEntries={[`/tenants/100/authorizers/${appid}/${detail}`]}>
    <Routes><Route path="/tenants/:tid/authorizers/:appid/:detail" element={<AccountDetail workspace={workspace} />} /></Routes>
  </MemoryRouter>)
}

it('展示授权给服务商的小程序权限集名称，保留未知权限的编号', () => {
  const page = renderDetail('wx-mini')
  expect(page).toContain('已授权给服务商的权限集')
  expect(page).toContain('获取小程序码')
  expect(page).toContain('ID 17')
  expect(page.indexOf('ID 17')).toBeLessThan(page.indexOf('获取小程序码'))
  expect(page).toContain('名称暂未收录')
  expect(page).toContain('ID 195')
})

it('公众号使用对应的权限集名称', () => {
  const page = renderDetail('wx-official')
  expect(page).toContain('消息管理')
  expect(page).not.toContain('获取小程序码')
})

it('账号类型待识别时只确认权限集编号', () => {
  const page = renderDetail('wx-unknown')
  expect(page).toContain('名称暂未收录')
  expect(page).toContain('ID 1')
  expect(page).not.toContain('消息管理')
})

it('保留域名深链，只读取服务器域名', () => {
  const page = renderDetail('wx-mini', 'domain')
  expect(page).toContain('服务器域名')
  expect(page).toContain('https://api.example.test')
  expect(read).not.toHaveBeenCalledWith('/tenants/100/authorizers/wx-mini/privacy')
  expect(page).not.toContain('编辑域名')
})

it('隐私深链只读取隐私保护指引', () => {
  const page = renderDetail('wx-mini', 'privacy')
  expect(page).toContain('用户隐私保护指引')
  expect(page).toContain('privacy@example.test')
  expect(read).not.toHaveBeenCalledWith('/tenants/100/authorizers/wx-mini/domain')
  expect(page).not.toContain('编辑隐私指引')
})

it('区分微信未返回生效域名和生效域名为空', () => {
  settings.effective = false
  const unavailable = renderDetail('wx-mini', 'domain')
  expect(unavailable).toContain('微信未返回')
  expect(unavailable).not.toContain('仅已配置')
  settings.effective = true
  const empty = renderDetail('wx-mini', 'domain')
  expect(empty).toContain('无域名')
  expect(empty).toContain('仅已配置')
  expect(empty).not.toContain('微信未返回')
})

it('线上版本在审核记录里显示审核通过并保留完整审核单号', () => {
  const page = renderDetail('wx-mini', 'audits')
  expect(page).toContain('审核通过')
  expect(page).not.toContain('已发布')
  expect(page).toContain('9007199254740993')
})

it('待发布和线上版分别展示各自的空态', () => {
  const page = renderDetail('wx-mini', 'versions')
  expect(page).toContain('审核通过后可发布')
  expect(page).toContain('尚未发布版本')
  expect(page).not.toContain('回退版本')
})

it('重新提审时不把上一次审核的反馈显示在新审核单中', () => {
  const page = renderDetail('wx-mini', 'audits')
  const reviewing = page.split('</tr>').find(row => row.includes('9007199254740995'))
  expect(reviewing).toContain('审核中')
  expect(reviewing).not.toContain('审核已由管理员撤回')
  expect(reviewing).not.toContain('2022')
})

it.each([['wx-official', 'privacy'], ['wx-mini', 'dispatch'], ['wx-mini', 'unknown']])(
  '无法访问 %s 的 %s 页签时显示概览', (appid, detail) => {
    const page = renderDetail(appid, detail)
    expect(page).toContain('账号信息')
    expect(read).not.toHaveBeenCalledWith(`/tenants/100/authorizers/${appid}/${detail}`)
    if (detail === 'dispatch') expect(read).not.toHaveBeenCalledWith(`/tenants/100/authorizers/${appid}/endpoint`)
  },
)
