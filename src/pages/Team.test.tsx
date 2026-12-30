// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { Team } from './Team'
import { WorkspaceSettings } from './WorkspaceSettings'
import type { WorkspaceDetail } from '../lib/model'

vi.mock('../lib/useRequest', () => ({
  useRequest: (path: string | null) => {
    const members = (['owner', 'admin', 'user'] as const).map((role, i) => ({
      account_id: String(i + 1), phone: '138****000' + i, role, created_at: '2026-12-03T08:00:00Z',
    }))
    const data = path?.endsWith('/members') ? members : path?.endsWith('/permissions') ? { permissions: [] } :
      ['mp.subscribe.manage', 'mp.subscribe.send', 'oa.subscribe.manage', 'oa.subscribe.send', 'oa.template.manage', 'oa.template.send', 'mp.users.view', 'access_key.manage', 'open_account.manage', 'mp.registration.manage', 'oa.menu.manage', 'oa.menu.publish', 'oa.reply.manage'].map(key => ({ key, ceiling: key === 'access_key.manage' || key === 'open_account.manage' || key === 'mp.registration.manage' ? 'admin' : 'user' }))
    return [{ status: 'success', data }, () => {}]
  },
}))

const workspace: WorkspaceDetail = { tenant_id: '100', name: '设计团队', status: 1, permissions: [], role: 'user' }

describe('团队与工作空间权限', () => {
  it('打开无权查看的邀请深链时提供说明并隐藏邀请操作', () => {
    const page = renderToStaticMarkup(<MemoryRouter><Team workspace={workspace} section="invitations" /></MemoryRouter>)
    expect(page).toContain('你没有权限查看发出的邀请')
    expect(page).not.toContain('邀请成员')
  })

  it('管理员仅能移除普通成员，分配账号需额外权限', () => {
    const admin = { ...workspace, role: 'admin' as const, permissions: ['member.manage'] }
    const page = renderToStaticMarkup(<MemoryRouter><Team workspace={admin} section="members" /></MemoryRouter>)
    expect(page.match(/>移除</g)).toHaveLength(1)
    expect(page).not.toContain('修改角色')
    expect(page).not.toContain('分配账号')
  })

  it.each(['owner', 'admin', 'user'] as const)('按 %s 身份提供转让、删除或退出', role => {
    const page = renderToStaticMarkup(<WorkspaceSettings workspace={{ ...workspace, role }} onChanged={() => {}} onExit={() => {}} />)
    expect(page.includes('转让所有权')).toBe(role === 'owner')
    expect(page.includes('删除工作空间')).toBe(role === 'owner')
    expect(page.includes('退出工作空间')).toBe(role !== 'owner')
  })
})

it('officialMenu 所有者可分别配置菜单草稿和发布权限', () => {
  const page = renderToStaticMarkup(<MemoryRouter><Team workspace={{ ...workspace, role: 'owner' }} section="roles" /></MemoryRouter>)
  expect(page).toContain('公众号菜单')
  expect(page).toContain('管理菜单草稿')
  expect(page).toContain('发布和下线菜单')
  expect(page).toContain('管理自动回复')
  for (const label of ['管理订阅通知模板', '发送订阅通知', '管理模板消息', '发送模板消息']) expect(page).toContain(label)
})

it('团队表格从序号开始，工作空间设置使用分组行', () => {
  const team = renderToStaticMarkup(<MemoryRouter><Team workspace={workspace} section="members" /></MemoryRouter>)
  expect(team).toContain('序号')
  expect(team).toContain('page-heading')
  const settings = renderToStaticMarkup(<WorkspaceSettings workspace={workspace} onChanged={() => {}} onExit={() => {}} />)
  expect(settings).toContain('settings-row')
})

it('微信账号组提供仅管理员可授予的开放平台注册和绑定权限', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
  const container = document.createElement('div')
  const root = createRoot(container)
  try {
    await act(async () => root.render(<MemoryRouter><Team workspace={{ ...workspace, role: 'owner' }} section="roles" /></MemoryRouter>))
    await act(async () => Array.from(container.querySelectorAll('button')).find(b => b.textContent.includes('工作空间与团队'))!.click())
    const keyOption = container.querySelector('.role-options > div')!
    expect(keyOption.querySelector('label')?.textContent).toContain('管理访问密钥、策略与账号绑定')
    expect(keyOption.textContent).toContain('仅管理员及以上')
    expect(keyOption.querySelector('p')).toBeNull()
    expect(container.querySelector<HTMLInputElement>('.role-options input')!.disabled).toBe(true)
    await act(async () => Array.from(container.querySelectorAll('button')).find(b => b.textContent.includes('微信账号'))!.click())
    expect(container.textContent).toContain('注册和绑定开放平台账号')
    expect(container.textContent).toContain('注册小程序')
    const checkboxes = () => Array.from(container.querySelectorAll<HTMLInputElement>('.role-options input'))
    expect(checkboxes().map(item => item.disabled)).toEqual([true, true])
    await act(async () => container.querySelector<HTMLInputElement>('input[value=admin]')!.click())
    expect(checkboxes().map(item => item.disabled)).toEqual([false, false])
    expect(checkboxes().map(item => item.checked)).toEqual([false, false])
    await act(async () => Array.from(container.querySelectorAll('button')).find(b => b.textContent.includes('小程序管理'))!.click())
    expect(container.textContent).toContain('查看小程序用户')
    expect(container.textContent).toContain('管理订阅消息模板')
    expect(container.textContent).toContain('发送订阅消息')
    expect(container.textContent).toContain('UnionID')
  } finally {
    await act(async () => root.unmount())
    vi.unstubAllGlobals()
  }
})
