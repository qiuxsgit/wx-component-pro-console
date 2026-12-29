// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { OpenAccounts } from './OpenAccounts'

const group = { id: '90123456789012345', open_appid: 'wxOpen', name: '会员', source: 'created' }
const bound = { appid: 'wxA', name: '商城', checked_at: '2026-12-26T00:00:00Z', account_type: 2, allowed: true, state: 'bound', open_appid: 'wxOpen', actions: ['refresh', 'unbind'] }
const free = { ...bound, open_appid: '', state: 'unbound', actions: ['refresh', 'create', 'bind'] }
const request = vi.fn()
const ok = (data: unknown) => Response.json({ code: 200, data })
let root: ReturnType<typeof createRoot>
beforeEach(() => {
  const computed = window.getComputedStyle
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('getComputedStyle', (element: Element) => computed(element))
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
  vi.stubGlobal('BroadcastChannel', class { postMessage() {} close() {} })
  vi.stubGlobal('fetch', request.mockReset())
  root = createRoot(document.body.appendChild(document.createElement('div')))
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.unstubAllGlobals()
})
const render = (role: 'owner' | 'user' = 'owner') => act(async () => {
  root.render(<MemoryRouter><OpenAccounts workspace={{ tenant_id: '1', name: '空间', status: 1, permissions: [], role }} /></MemoryRouter>)
})
const button = (label: string) => Array.from(document.querySelectorAll('button')).find(b => b.textContent.replace(/\s/g, '') === label)
const rowAction = (label: string) => act(async () => {
  Array.from(document.querySelectorAll<HTMLButtonElement>('tbody button')).find(b => b.textContent === label)!.click()
})
const writes = () => request.mock.calls.filter(([, init]) => init.method === 'POST')

it('只读成员只看到已分配绑定，缺权限与只读分开显示', async () => {
  request.mockImplementation(async () => ok({ groups: [group, { ...group, id: '9', name: '不可见', open_appid: 'wxHidden' }], accounts: [{ ...bound, actions: [] },
    { ...bound, appid: 'wxB', name: '其他', allowed: false, state: 'unmanaged', open_appid: '', actions: [] }] }))
  await render('user')
  expect(document.body.textContent).toContain('会员')
  expect(document.body.textContent).not.toContain('不可见')
  expect(document.body.textContent).toContain('缺少权限')
  expect(button('解绑')).toBeUndefined()
  expect(button('删除')).toBeUndefined()
  expect(button('重新授权')).toBeUndefined()
  expect(writes()).toHaveLength(0)
})

it('仅首次逐项核实未纳管账号，失败保留，其他账号继续同步', async () => {
  const accounts = ['wxB', 'wxC'].map(appid => ({ ...bound, appid, state: 'unmanaged', open_appid: '', actions: ['refresh'] }))
  request.mockImplementation(async (url: string) => url.endsWith('/open-accounts') ? ok({ groups: [group], accounts: [bound, ...accounts] })
    : url.includes('/wxB/') ? Response.json({ code: 502, message: '微信暂不可用' }) : ok({ state: 'unbound' }))
  await render()
  await render()
  expect(writes().map(([url]) => url)).toEqual(['wxB', 'wxC'].map(id => '/api/v1/tenants/1/authorizers/' + id + '/open-account/refresh'))
  expect(document.body.textContent.match(/微信暂不可用/g)).toHaveLength(1)
})

it('解绑必须输入大小写一致的完整微信 AppID', async () => {
  request.mockImplementation(async () => ok({ groups: [group], accounts: [bound] }))
  await render()
  await act(async () => button('解绑')!.click())
  const input = document.querySelector<HTMLInputElement>('.ant-modal input')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'wxa')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  expect(button('确认解绑')!.disabled).toBe(true)
  expect(writes()).toHaveLength(0)
})

it.each(['未绑定', '搜索名称'])('%s时注册返回待核实，仍展示返回值和核实入口且不重放变更', async mode => {
  const pending = { ...bound, name: '新名称', state: 'pending', actions: ['refresh'] }
  request.mockImplementation(async (url: string) => url.endsWith('/create') ? ok(pending) : ok({ groups: [], accounts: [writes().length ? pending : free] }))
  await render()
  if (mode === '未绑定') {
    await act(async () => Array.from(document.querySelectorAll('label')).find(label => label.textContent.includes('未绑定'))!.click())
    expect(document.querySelector('.ant-segmented-item-selected')?.textContent).toContain('未绑定')
  } else {
    const input = document.querySelector<HTMLInputElement>('.open-toolbar input.ant-input')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '商城')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(input.value).toBe('商城')
  }
  await rowAction('注册并绑定')
  const submit = document.querySelector<HTMLButtonElement>('.ant-modal .ant-btn-primary')!
  await act(async () => submit.click())
  expect(writes()).toHaveLength(1)
  expect(writes()[0][0]).toContain('/create')
  expect(writes()[0][1].headers.get('X-Workspace-Request')).toBe('1')
  expect(document.body.textContent).toContain('待核实')
  expect(document.body.textContent).toContain('wxOpen')
  expect(button('注册并绑定')).toBeUndefined()
  expect(button('核实')).toBeDefined()
})

it('注册并核实后展示本地名称、首个账号及开放平台 AppID', async () => {
  request.mockImplementation(async (url: string) => url.endsWith('/create') ? ok(bound) :
    ok(writes().length ? { groups: [group], accounts: [{ ...bound, appid: 'wxOther' }, bound] } : { groups: [], accounts: [free] }))
  await render()
  await rowAction('注册并绑定')
  await act(async () => document.querySelector<HTMLButtonElement>('.ant-modal .ant-btn-primary')!.click())
  const modal = document.querySelector('[role=dialog]')!.textContent
  for (const text of ['注册并绑定成功', '会员', '商城', '开放平台 AppID', 'wxOpen']) expect(modal).toContain(text)
  await act(async () => button('查看指引')!.click())
  expect(document.querySelector('[role=dialog]')!.textContent).toContain('wxA')
  await act(async () => button('返回')!.click())
  expect(document.body.textContent).toContain('注册并绑定成功')
  await act(async () => button('完成')!.click())
  await rowAction('完善邮箱')
  await act(async () => button('返回')!.click())
  expect(document.querySelector('[role=dialog]')).toBeNull()
  expect(writes()).toHaveLength(1)
})

it('手填目标再次确认，绑定失败保留原因并读取最新列表', async () => {
  request.mockImplementation(async (url: string) => url.endsWith('/bind') ? Response.json({ code: 409, message: '账号主体不一致' })
    : ok({ groups: [], accounts: [free] }))
  await render()
  await rowAction('绑定已有')
  const input = document.querySelector<HTMLInputElement>('.ant-modal input.ant-input')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'wxManual')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await act(async () => button('下一步')!.click())
  expect(writes()).toHaveLength(0)
  expect(document.querySelector('[role=dialog]')!.textContent).toContain('wxManual')
  await act(async () => button('确认绑定')!.click())
  expect(writes()).toHaveLength(1)
  expect(JSON.parse(writes()[0][1].body)).toEqual({ open_appid: 'wxManual' })
  expect(document.body.textContent).toContain('账号主体不一致')
  expect(request.mock.lastCall?.[0]).toBe('/api/v1/tenants/1/open-accounts')
})

it.each(['manual', 'discovered'])('外部来源 %s 只在详情按条件提供邮箱指引，返回后保留详情', async source => {
  request.mockImplementation(async () => ok({ groups: [{ ...group, source }], accounts: [bound] }))
  await render()
  expect(button('完善邮箱')).toBeUndefined()
  await rowAction('详情')
  expect(document.body.textContent).toContain('适用于服务商代注册')
  await act(async () => button('查看指引')!.click())
  await act(async () => button('返回')!.click())
  expect(document.body.textContent).toContain('开放平台账号详情')
  expect(request).toHaveBeenCalledOnce()
})

it('注册成功后清除同一账号先前核实失败提示', async () => {
  request.mockImplementation(async (url: string) => url.endsWith('/refresh') ? Response.json({ code: 502, message: '微信暂不可用' })
    : url.endsWith('/create') ? ok(bound) : ok(writes().length > 1 ? { groups: [group], accounts: [bound] } : { groups: [], accounts: [free] }))
  await render()
  await rowAction('核实')
  expect(document.body.textContent).toContain('微信暂不可用')
  await rowAction('注册并绑定')
  await act(async () => document.querySelector<HTMLButtonElement>('.ant-modal .ant-btn-primary')!.click())
  expect(document.body.textContent).not.toContain('微信暂不可用')
})

it.each(['bound', 'pending'])('关系为 %s 时所有者也不能删除', async state => {
  request.mockImplementation(async () => ok({ groups: [group], accounts: [{ ...bound, state, actions: [] }] }))
  await render()
  expect(button('删除')?.disabled).toBe(true)
})

it('删除空账号须确认，保留完整 ID，成功后刷新列表和绑定候选', async () => {
  let deleted = false
  request.mockImplementation(async (_url: string, init: RequestInit) => {
    if (init.method === 'DELETE') {
      deleted = true
      return ok(null)
    }
    return ok({ groups: deleted ? [] : [group], accounts: [free] })
  })
  await render()
  await act(async () => button('删除')!.click())
  const modal = document.querySelector('[role=dialog]')!.textContent
  for (const text of ['会员', 'wxOpen', '不会注销']) expect(modal).toContain(text)
  await act(async () => button('取消')!.click())
  expect(request).toHaveBeenCalledOnce()
  await act(async () => button('删除')!.click())
  await act(async () => button('确认删除')!.click())
  const calls = request.mock.calls.filter(([, init]) => init.method === 'DELETE')
  expect(calls).toHaveLength(1)
  expect(calls[0][0]).toBe('/api/v1/tenants/1/open-accounts/' + group.id)
  expect(calls[0][1].headers.get('X-Workspace-Request')).toBe('1')
  expect(document.body.textContent).not.toContain('wxOpen')
  await rowAction('绑定已有')
  expect(document.querySelector('[role=dialog]')!.textContent).toContain('仅用于本次绑定')
})

it('确认时新增绑定，保留错误并刷新删除状态', async () => {
  request.mockImplementationOnce(async () => ok({ groups: [group], accounts: [] }))
    .mockImplementationOnce(async () => Response.json({ code: 409, message: '请先核实或解绑' }))
    .mockImplementation(async () => ok({ groups: [group], accounts: [bound] }))
  await render()
  await act(async () => button('删除')!.click())
  await act(async () => button('确认删除')!.click())
  expect(document.body.textContent).toContain('请先核实或解绑')
  expect(button('删除')?.disabled).toBe(true)
})
