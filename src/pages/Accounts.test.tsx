import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Route, Routes, useParams } from 'react-router-dom'
import { beforeEach, expect, it, vi } from 'vitest'
import type { WorkspaceDetail } from '../lib/model'
import { AccountDetail, useWeChatAccount } from './Accounts'

const { read } = vi.hoisted(() => ({ read: vi.fn() }))
vi.mock('../lib/useRequest', () => ({ useRequest: read }))

beforeEach(() => {
  read.mockReset().mockImplementation((request: string | null) => {
    const path = request?.split('?')[0]
    const accountType = path?.includes('/wx-mini') ? 2 : path?.includes('/wx-official') ? 1 : 0
    let data: unknown = { appid: path?.split('/').at(-1), account_type: accountType, auth_status: 1 }
    if (path?.endsWith('/funcinfo')) data = { func_ids: accountType === 2 ? [17, 195] : [1, 17] }
    if (path?.endsWith('/slots')) data = { trial: null, auditing: null, approved: null, released: null }
    if (path?.endsWith('/versions')) data = { items: [], total: 0 }
    if (path?.endsWith('/privacy')) data = {
      code_exist: 1, update_time: 0, privacy_list: [], privacy_desc: [],
      owner_setting: { contact_email: 'privacy@example.com' },
      setting_list: [{ privacy_key: 'Album', privacy_label: '相册', privacy_text: '用于保存作品' }],
    }
    if (path?.endsWith('/audits')) data = { items: [
      { id: '5', audit_id: '9007199254740993', stage: 'released', user_version: '2.7.9', user_desc: '', audit_reason: '', audited_at: null },
      { id: '6', audit_id: '9007199254740995', stage: 'auditing', user_version: '3.0.0', user_desc: '', audit_reason: '',
        audited_at: '2022-01-01T00:00:00Z', note: '审核已由管理员撤回' },
    ], total: 2 }
    return [{ status: 'success', data }, () => {}]
  })
})

const workspace: WorkspaceDetail = { tenant_id: '100', name: '示例工作空间', status: 1, permissions: [], role: 'user' }

function AccountDetailPage() {
  const { appid } = useParams()
  const profileRequest = useWeChatAccount(workspace.tenant_id, appid)
  return <AccountDetail workspace={workspace} profileRequest={profileRequest} onReauthorize={vi.fn()} onRemoved={vi.fn()} />
}

function renderDetail(appid: string, detail = 'permissions') {
  return renderToStaticMarkup(<MemoryRouter initialEntries={[`/tenants/100/authorizers/${appid}/${detail}`]}>
    <Routes><Route path="/tenants/:tid/authorizers/:appid/:detail" element={<AccountDetailPage />} /></Routes>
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

it('旧域名链接显示账号概览且不查询设置', () => {
  const page = renderDetail('wx-mini', 'domain')
  expect(page).toContain('账号信息')
  expect(page).not.toContain('>域名<')
  expect(read).not.toHaveBeenCalledWith('/tenants/100/authorizers/wx-mini/domain')
  expect(read).not.toHaveBeenCalledWith('/tenants/100/authorizers/wx-mini/privacy?privacy_ver=1')
})

it('小程序隐私深链默认查询现网版并展示只读设置', () => {
  const page = renderDetail('wx-mini', 'privacy')
  expect(page).toContain('用户隐私保护指引')
  expect(page).toContain('由服务商维护')
  expect(page).toContain('用于保存作品')
  expect(page).not.toContain('编辑开发版指引')
  expect(read).toHaveBeenCalledWith('/tenants/100/authorizers/wx-mini/privacy?privacy_ver=1')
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
    expect(read.mock.calls.some(([path]) => path?.split('?')[0] === `/tenants/100/authorizers/${appid}/${detail}`)).toBe(false)
    if (detail === 'dispatch') expect(read).not.toHaveBeenCalledWith(`/tenants/100/authorizers/${appid}/endpoint`)
  },
)
