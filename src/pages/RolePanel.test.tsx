// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { expect, it, vi } from 'vitest'
import { api } from '../lib/api'
import { Team } from './Team'

vi.mock('../lib/api', async original => ({ ...await original<typeof import('../lib/api')>(), api: vi.fn() }))

it('切换角色保留修改，确认授予与收回后提交该角色的全部权限', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
  const catalog = ['oa.content.manage', 'oa.publish', 'oa.mass.send', 'oa.publish.delete', 'oa.fans.view', 'oa.fans.manage', 'oa.analytics.view', 'mp.audit']
  vi.mocked(api).mockImplementation(async path => {
    if (path.endsWith('/members')) return ['admin', 'user', 'user'].map((role, i) => ({ account_id: String(i + 1), role }))
    if (path.endsWith('/permission-catalog')) return catalog.map(key => ({ key, ceiling: 'user' }))
    return { permissions: ['mp.audit', 'oa.publish'] }
  })
  const container = document.body.appendChild(document.createElement('div'))
  const root = createRoot(container)
  const click = async (text: string) => {
    const el = [...document.querySelectorAll<HTMLElement>('button, label')].find(e => e.textContent?.includes(text))
    expect(el, text).toBeDefined()
    await act(async () => el!.click())
  }
  try {
    await act(async () => root.render(<MemoryRouter><Team section="roles" workspace={{ role: 'owner', tenant_id: '42', permissions: [], status: 1, name: '团队' }} /></MemoryRouter>))
    for (const label of ['公众号运营', '内容管理', '图文发布', '图文群发', '图文删除', '粉丝查看', '粉丝管理', '数据分析']) expect(container.textContent).toContain(label)
    await click('图文群发')
    expect(container.textContent).toContain('指定粉丝群发还需要')
    await click('图文发布')
    await click('管理员')
    await click('粉丝查看')
    await click('普通成员')
    await click('保存角色权限')
    const modal = document.querySelector('[role="dialog"]')?.textContent
    expect(modal).toMatch(/普通成员.*2.*位成员/)
    expect(modal).toMatch(/授予.*图文群发/)
    expect(modal).toMatch(/收回.*图文发布/)
    expect(modal).toContain('定时任务')
    await click('确认保存')
    expect(api).toHaveBeenCalledWith('/tenants/42/roles/user/permissions', { method: 'PUT', body: { permissions: ['mp.audit', 'oa.mass.send'] } })
  } finally {
    await act(() => root.unmount())
    container.remove()
    vi.unstubAllGlobals()
  }
})
