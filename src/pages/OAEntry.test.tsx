// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { createMemoryRouter, MemoryRouter, Route, RouterProvider, Routes, useLocation } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { api, ApiError } from '../lib/api'
import { WorkspaceApplication } from '../workspace'
import { OAEntry } from './OAEntry'

vi.mock('../lib/api', async importOriginal => ({ ...await importOriginal<typeof import('../lib/api')>(), api: vi.fn() }))

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  sessionStorage.clear()
})

function CurrentPath() {
  const { pathname, search } = useLocation()
  return <>{pathname + search}</>
}

async function renderEntry(search: string) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.createElement('div')
  const root = createRoot(container)
  await act(async () => root.render(<MemoryRouter initialEntries={['/oa-entry' + search]}>
    <Routes>
      <Route path="/oa-entry" element={<OAEntry search={search} onExpired={vi.fn()} />} />
      <Route path="*" element={<CurrentPath />} />
    </Routes>
  </MemoryRouter>))
  const text = container.textContent
  await act(() => root.unmount())
  return text
}

it.each([false, true])('无独立域名时提示管理员补齐配置，不跳转，enabled=%s', async enabled => {
  const replace = vi.fn()
  vi.stubGlobal('window', Object.create(window, { location: { value: { replace } } }))
  vi.mocked(api).mockResolvedValue({ enabled })
  expect(await renderEntry('?tid=8&appid=wx&page=content%2Fmaterials')).toContain('请联系管理员检查公众号接入配置、微信工作台和公众号工作台地址')
  expect(replace).not.toHaveBeenCalled()
})

it.each(['draft_id=123', 'draft_id=123&mcp_push=Abc_1-2&mcp_revision=4'])('跨域仅在完成表单追加当前工作空间、账号和页面的查询 %s，签发后清理', async query => {
  const oa_origin = 'https://oa.example.com'
  const code = 'c'.repeat(64), state = 'a'.repeat(64), challenge = 'b'.repeat(64)
  const replace = vi.fn()
  vi.stubGlobal('window', Object.create(window, { location: { value: { origin: 'https://console.example.com', replace } } }))
  const submitted: object[] = []
  vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(function (this: HTMLFormElement) {
    expect(this.method).toBe('post')
    expect(this.action).toBe(oa_origin + '/api/oa/v1/handoff/complete')
    submitted.push(Object.fromEntries(new FormData(this)))
  })
  vi.mocked(api).mockImplementation(async (_, options) => options?.method === 'POST' ? { code } : { enabled: true, oa_origin })
  const target = '?tid=8&appid=wx&page=editor'
  await renderEntry(target + '&' + query)
  expect(replace).toHaveBeenCalledWith(oa_origin + '/api/oa/v1/handoff/start' + target)
  const callback = target + '&state=' + state + '&challenge=' + challenge
  await renderEntry(callback.replace('appid=wx', 'appid=wx2'))
  await renderEntry(callback)
  expect(api).toHaveBeenLastCalledWith('/tenants/8/authorizers/wx/oa-entry', expect.objectContaining({
    method: 'POST', body: { state, challenge, page: 'editor' },
  }))
  expect(submitted).toEqual([{ state, code }, { state, code, query: '?' + query }])
  expect(sessionStorage.length).toBe(0)
})

const records = '/oa-entry?tid=8&appid=wx&page=content%2Frecords&job=45'
it.each([
  [true, records], [false, records], [true, '/login'],
  [true, '/tenants/8/authorizers/wx/content/editor?draft_id=45&code=secret'],
  [false, '/tenants/8/authorizers/wx/content/editor?draft_id=45&code=secret'],
] as const)('仅有效入口交接或保留登录目标，已登录 %s 路径 %s', async (signedIn, path) => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.mocked(api).mockClear().mockImplementation(async path => {
    if (path === '/auth/me') {
      if (!signedIn) throw new ApiError('登录已过期', 401)
      return { account_id: '1' }
    }
    if (path === '/tenants') return []
    if (path === '/tenants/8') return { tenant_id: '8', name: '空间', permissions: [] }
    if (path.endsWith('/authorizers')) return { items: [] }
    if (path.endsWith('/oa-entry')) return { enabled: true, oa_origin: 'https://oa.example.com' }
    throw new Error(path)
  })
  const replace = vi.fn()
  vi.stubGlobal('window', Object.create(window, { location: { value: { replace } } }))
  const router = createMemoryRouter([
    ...signedIn ? [] : [{ path: '/login', element: <CurrentPath /> }],
    { path: '*', element: <WorkspaceApplication /> },
  ], { initialEntries: [path === '/login' ? { pathname: path, state: { returnTo: records } } : path] })
  const root = createRoot(document.createElement('div'))
  await act(async () => root.render(<RouterProvider router={router} />))
  if (signedIn && (path === records || path === '/login')) {
    expect(replace).toHaveBeenCalledWith('https://oa.example.com/api/oa/v1/handoff/start?tid=8&appid=wx&page=content%2Frecords')
  } else {
    expect(replace).not.toHaveBeenCalled()
    if (!signedIn) expect(router.state.location.state.returnTo).toBe(path === records ? records : path.split('?')[0])
  }
  await act(() => root.unmount())
  router.dispose()
})
