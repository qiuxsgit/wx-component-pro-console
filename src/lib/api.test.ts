import { afterEach, expect, test, vi } from 'vitest'
import { api } from './api'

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
