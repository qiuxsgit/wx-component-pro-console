import { afterEach, expect, test, vi } from 'vitest'
import { api, getSiteBrand } from './api'

const respond = (value: object) => new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } })
afterEach(() => vi.unstubAllGlobals())

test('creates a workspace using same-origin credentials and preserves its string ID', async () => {
  const id = '9223372036854775807'
  const fetchMock = vi.fn(async () => respond({ code: 201, data: { tenant_id: id } }))
  vi.stubGlobal('fetch', fetchMock)
  await expect(api('/tenants', { method: 'POST', body: { name: '工作空间' } })).resolves.toEqual({ tenant_id: id })
  expect(fetchMock).toHaveBeenCalledWith('/api/v1/tenants', expect.objectContaining({
    credentials: 'same-origin', method: 'POST', body: '{"name":"工作空间"}',
  }))
})

test('recognizes a signed-out session from the HTTP 200 business envelope', async () => {
  vi.stubGlobal('fetch', async () => respond({ code: 401, subCode: 40101, message: '会话已过期', requestId: 'test' }))
  await expect(api('/auth/me')).rejects.toMatchObject({ code: 401, subCode: 40101, requestId: 'test' })
})

test('reads the current site brand from the same-origin public endpoint without session cookies', async () => {
  const settings = { platform_name: '华翠网络工作室', icon_url: 'https://example.com/brand.png' }
  const fetchMock = vi.fn(async () => respond({ code: 200, data: settings }))
  vi.stubGlobal('fetch', fetchMock)
  const { signal } = new AbortController()

  await expect(getSiteBrand(signal)).resolves.toEqual(settings)
  expect(fetchMock).toHaveBeenCalledWith('/api/public/v1/site', { credentials: 'omit', cache: 'no-store', signal })
})

test('officialMenu 匹配通过工作台写请求发送，OpenID 只在请求体中', async () => {
  const send = vi.fn<(path: string, options: RequestInit) => Promise<Response>>(async () => respond({ code: 200, data: {} }))
  vi.stubGlobal('fetch', send)
  await api('/tenants/1/authorizers/wx/menu/match', { method: 'POST', body: { user_id: 'sample' } })
  const [path, options] = send.mock.calls[0]
  expect(new Headers(options.headers).get('X-Workspace-Request')).toBe('1')
  expect(path).not.toContain('sample')
  expect(options.body).toBe('{"user_id":"sample"}')
})

test('保存自动回复时携带工作台请求头', async () => {
  const send = vi.fn<(path: string, options: RequestInit) => Promise<Response>>(async () => respond({ code: 200, data: {} }))
  vi.stubGlobal('fetch', send)
  await api('/tenants/1/authorizers/wx/auto-reply', { method: 'PUT', body: { rules: [] } })
  expect(new Headers(send.mock.calls[0][1].headers).get('X-Workspace-Request')).toBe('1')
})

test('资质图片和类目变更携带工作台请求头，浏览器生成 multipart 边界', async () => {
  const send = vi.fn<(path: string, options: RequestInit) => Promise<Response>>(async () => respond({ code: 200, data: {} }))
  vi.stubGlobal('fetch', send)
  const body = new FormData()
  body.set('file', new Blob(['image']), 'permit.png')
  await api('/tenants/1/authorizers/wx/categories/file', { method: 'POST', body })
  await api('/tenants/1/authorizers/wx/categories/add', { method: 'POST', body: { first: 1, second: 2 } })
  for (const [, opts] of send.mock.calls) expect(new Headers(opts.headers).get('X-Workspace-Request')).toBe('1')
  expect(send.mock.calls[0][1].body).toBe(body)
  expect(new Headers(send.mock.calls[0][1].headers).has('Content-Type')).toBe(false)
})

test('访问密钥的创建、修改、吊销需要工作台请求头', async () => {
  const send = vi.fn<(path: string, options: RequestInit) => Promise<Response>>(async () => respond({ code: 200, data: {} }))
  vi.stubGlobal('fetch', send)
  await api('/tenants/1/access-keys', { method: 'POST', body: { appids: ['wx1', 'wx2'] } })
  await api('/tenants/1/access-keys/3', { method: 'PUT', body: { appids: ['wx2'] } })
  await api('/tenants/1/access-keys/3/revoke', { method: 'POST' })
  for (const [, options] of send.mock.calls) expect(new Headers(options.headers).get('X-Workspace-Request')).toBe('1')
})

test('保存隐私指引和上传补充文件均带工作台请求头', async () => {
  const send = vi.fn<(path: string, options: RequestInit) => Promise<Response>>(async () => respond({ code: 200, data: {} }))
  vi.stubGlobal('fetch', send)
  const body = new FormData()
  body.set('file', new Blob(['说明']), 'policy.txt')
  await api('/tenants/1/authorizers/wx/privacy/file', { method: 'POST', body })
  await api('/tenants/1/authorizers/wx/privacy', { method: 'POST', body: { setting_list: null } })
  for (const [, opts] of send.mock.calls) expect(new Headers(opts.headers).get('X-Workspace-Request')).toBe('1')
  expect(send.mock.calls[0][1].body).toBe(body)
  expect(new Headers(send.mock.calls[0][1].headers).has('Content-Type')).toBe(false)
})

test('发起注册和原单操作都携带工作台请求头', async () => {
  const send = vi.fn<(path: string, options: RequestInit) => Promise<Response>>(async () => respond({ code: 200, data: {} }))
  vi.stubGlobal('fetch', send)
  for (const action of ['', '/2/refresh', '/2/resume', '/2/cancel']) {
    await api(`/tenants/1/mini-program-registrations${action}`, { method: 'POST' })
  }
  for (const [, options] of send.mock.calls) expect(new Headers(options.headers).get('X-Workspace-Request')).toBe('1')
})
