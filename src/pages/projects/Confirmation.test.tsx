// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { WorkspaceApplication } from '../../workspace'

const endpoint = '/api/v1/tenants/12/mcp-confirmations/ABCDEFGHIJKLMNOPQRSTUVWXYZ'
const profile = '/tenants/12/settings/profile'
const path = '/tenants/12/mcp-tokens'
const confirm = 'mcp_confirm=ABCDEFGHIJKLMNOPQRSTUVWXYZ'
const workspace = { tenant_id: '12', name: '工作空间甲', role: 'user' as const, status: 1, permissions: [] }
const account = { account_id: '15', phone: '13800138000', has_password: true }
let dispose: () => void
async function open(tool = 'release_mp_version', expired = false, entry = path + '?' + confirm, args?: object, result: object = { operation: '处理完成' }) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal('matchMedia', () => ({ matches: true, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }))
  const style = window.getComputedStyle
  vi.stubGlobal('getComputedStyle', (element: Element) => style(element))
  const request = vi.fn(async (url: string, init: RequestInit) => {
    if (url === '/api/v1/auth/me') return Response.json({ code: 200, data: account })
    if (url === '/api/v1/tenants') return Response.json({ code: 200, data: [workspace] })
    if (url === '/api/v1/tenants/12') return Response.json({ code: 200, data: workspace })
    if (url === '/api/v1/tenants/12/mcp-tokens') return Response.json({ code: 200, data: { items: [], actions: {} } })
    if (url !== endpoint) return new Promise(() => {})
    const data = init.method === 'POST' ? { result, warning: '结果未能同步，请勿重复操作', dispatch_secret: tool === 'update_dispatch_config' ? 'one-time-secret' : undefined } : {
      tool, token_name: '测试客户端', summary: '核对说明', expires_at: Math.floor(Date.now() / 1000) + (expired ? -60 : 300),
      arguments: args ?? { appid: 'wx_a', audit_id: '9007199254740993', version_id: '45', content: '<img src="x">', auto_release: true },
    }
    return Response.json({ code: 200, data })
  })
  vi.stubGlobal('fetch', request)
  const router = createMemoryRouter([{ path: '*', element: <WorkspaceApplication /> }], { initialEntries: [entry] })
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  dispose = () => { act(() => root.unmount()); host.remove(); router.dispose() }
  await act(async () => root.render(<RouterProvider router={router} />))
  return { router, writes: () => request.mock.calls.filter(([, opts]) => opts.method === 'POST') }
}
afterEach(() => {
  dispose()
  vi.unstubAllGlobals()
})
const dialog = () => document.querySelector('[role=dialog]')!
function button(label: string) {
  const node = Array.from(dialog().querySelectorAll('button')).find(item => item.textContent?.replaceAll(' ', '') === label)
  expect(node, label).toBeDefined()
  return node!
}

it('普通成员从管理菜单直达个人令牌页，无需项目或访问密钥权限', async () => {
  const { router } = await open(undefined, false, profile)
  const menu = Array.from(document.querySelectorAll<HTMLElement>('nav [role=menuitem]'))
  expect(menu.map(item => item.textContent)).not.toContain('访问密钥')
  const tokens = menu.find(item => item.textContent === 'MCP 令牌')
  expect(tokens).toBeDefined()
  await act(async () => tokens!.click())
  expect(router.state.location.pathname).toBe(path)
  expect(document.querySelector('nav .ant-menu-item-selected')?.textContent).toBe('MCP 令牌')
  expect(document.querySelector('main')?.textContent).toContain('签发令牌')
  expect(dialog()).toBeNull()
})

it.each([
  ['?tab=tokens', ''],
  ['?tab=tokens&' + confirm, '?' + confirm],
  ['?' + confirm + '&tab=tokens', '?' + confirm],
])('旧令牌链接转到当前空间的独立页面 %s', async (query, search) => {
  const { router, writes } = await open(undefined, false, profile + query)
  expect(router.state.historyAction).toBe('REPLACE')
  expect(router.state.location.pathname).toBe(path)
  expect(router.state.location.search).toBe(search)
  expect(!!dialog()).toBe(!!search)
  expect(writes()).toEqual([])
})

it.each(['approve', 'cancel'])('展示目标版本与风险，人为选择 %s 才提交决定', async decision => {
  const { router, writes } = await open()
  expect(writes()).toEqual([])
  for (const text of ['测试客户端', '工作空间甲', '发布小程序', '线上版本', 'wx_a', '9007199254740993', '45', '核对说明', '<img src="x">']) {
    expect(dialog()?.textContent).toContain(text)
  }
  expect(dialog().querySelector('img')).toBeNull()
  await act(async () => button(decision === 'approve' ? '确认执行' : '取消操作').click())
  expect(writes()).toHaveLength(1)
  const [url, init] = writes()[0]
  expect(url).toBe(endpoint)
  expect(init.body).toBe(JSON.stringify({ decision }))
  expect(new Headers(init.headers).get('X-Workspace-Request')).toBe('1')
  expect(dialog().textContent).toContain('处理完成')
  expect(dialog().textContent).toContain('结果未能同步，请勿重复操作')
  await act(async () => button('关闭').click())
  expect(router.state.location.pathname).toBe(path)
  expect(router.state.location.search).toBe('')
})

it.each([['submit_mp_audit', '自动发布'], ['run_writing_assistant', '点数'], ['mass_send', '群发']])(
  '过期的 %s 请求显示风险，不能执行', async (tool, warning) => {
    const { writes } = await open(tool, true)
    expect(dialog()?.textContent).toContain(warning)
    expect(dialog().textContent).toContain('已过期')
    expect(button('确认执行').disabled).toBe(true)
    expect(writes()).toEqual([])
  })

it('仅确认后向登录用户展示一次性签名密钥，关闭后清除', async () => {
  await open('update_dispatch_config')
  expect(document.body.textContent).not.toContain('one-time-secret')
  await act(async () => button('确认执行').click())
  expect(dialog().textContent).toContain('one-time-secret')
  expect(dialog().textContent).toContain('仅展示这一次')
  expect(dialog().querySelector('.ant-typography-copy')).not.toBeNull()
  await act(async () => button('已保存，关闭').click())
  expect(document.body.textContent).not.toContain('one-time-secret')
  expect(sessionStorage.length).toBe(0)
})

it.each(['patch_key_bindings', 'update_key_policy'])('核对 %s 变更、拒绝来源和恢复项，仅提交本人决定', async tool => {
  const change = tool === 'patch_key_bindings'
    ? { key_id: '9007199254740993', version: 4, remove: [{ policy_code: 'Stop', appids: ['wx_a'] }], add: [] }
    : { code: 'Stop', version: 3, name: '新策略', document: { Version: '1', Statement: [{ Effect: 'Deny', Action: ['mp:Code2Session'] }] } }
  const impact = { preview_version: 'internal-version', confirmation_required: true, keys: [
    { id: '9007199254740993', name: '订单服务', version: 4, accounts: [{ appid: 'wx_a', allowed: [],
      denied_by: { 'mp:Code2Session': ['NoLogin'] }, unavailable: ['mp:MessageTarget'], added: ['mp:MessageTarget'], removed: [], restored: ['mp:MessageTarget'] }] },
  ] }
  const { writes } = await open(tool, false, undefined, { change, impact })
  for (const label of ['Stop', '订单服务', 'wx_a', '恢复 mp:MessageTarget', '来自 NoLogin']) expect(dialog().textContent).toContain(label)
  expect(dialog().textContent).not.toContain('立即')
  expect(dialog().textContent).toContain('暂不可用 mp:MessageTarget')
  expect(dialog().textContent).not.toContain('internal-version')
  expect(writes()).toEqual([])
  await act(async () => button('确认执行').click())
  expect(writes().map(([, init]) => init.body)).toEqual(['{"decision":"approve"}'])
})

it('草稿入库后提交失败，保留模板编号且不显示成功', async () => {
  await open('import_and_commit_mp_code', false, undefined, { draft_id: '0', project_id: '8' },
    { completed: false, status: 'commit_failed', template_id: '98765' })
  expect(dialog().textContent).toContain('入库并提交体验版')
  await act(async () => button('确认执行').click())
  expect(dialog().textContent).toContain('98765')
  expect(dialog().textContent).toContain('模板已入库，体验版提交失败')
  expect(dialog().textContent).not.toContain('操作已提交')
})
