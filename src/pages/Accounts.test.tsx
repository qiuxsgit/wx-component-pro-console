import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { expect, it, vi } from 'vitest'
import type { WorkspaceDetail } from '../lib/model'
import { AccountDetail } from './Accounts'

vi.mock('../lib/useRequest', () => ({
  useRequest: (path: string | null) => {
    const accountType = path?.includes('/wx-mini') ? 2 : path?.includes('/wx-official') ? 1 : 0
    const data = path?.endsWith('/funcinfo')
      ? { func_ids: accountType === 2 ? [17, 195] : [1, 17] }
      : { appid: path?.split('/').at(-1), account_type: accountType, auth_status: 1 }
    return [{ status: 'success', data }, () => {}]
  },
}))

const workspace: WorkspaceDetail = { tenant_id: '100', name: '示例工作空间', status: 1, permissions: [], role: 'user' }

function renderPermissions(appid: string) {
  return renderToStaticMarkup(<MemoryRouter initialEntries={[`/tenants/100/authorizers/${appid}/permissions`]}>
    <Routes><Route path="/tenants/:tid/authorizers/:appid/:detail" element={<AccountDetail workspace={workspace} />} /></Routes>
  </MemoryRouter>)
}

it('展示授权给服务商的小程序权限集名称，保留未知权限的编号', () => {
  const page = renderPermissions('wx-mini')
  expect(page).toContain('已授权给服务商的权限集')
  expect(page).toContain('获取小程序码')
  expect(page).toContain('ID 17')
  expect(page.indexOf('ID 17')).toBeLessThan(page.indexOf('获取小程序码'))
  expect(page).toContain('名称暂未收录')
  expect(page).toContain('ID 195')
})

it('公众号使用对应的权限集名称', () => {
  const page = renderPermissions('wx-official')
  expect(page).toContain('消息管理')
  expect(page).not.toContain('获取小程序码')
})

it('账号类型待识别时只确认权限集编号', () => {
  const page = renderPermissions('wx-unknown')
  expect(page).toContain('名称暂未收录')
  expect(page).toContain('ID 1')
  expect(page).not.toContain('消息管理')
})
