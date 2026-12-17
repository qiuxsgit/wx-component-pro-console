import { createECDH, hkdfSync } from 'node:crypto'
import { expect, it, vi } from 'vitest'
import { createAccessKey } from './accessKeys'

it('创建时仅交换临时公钥，客户端和服务端各自得到相同的 AccessSecret', async () => {
  const server = createECDH('prime256v1')
  const reply = { id: '1', access_key: 'ak_example', server_public_key: server.generateKeys('base64') }
  const send = vi.fn<(path: string, request: RequestInit) => Promise<Response>>(async () => Response.json({ code: 201, data: reply }))
  vi.stubGlobal('fetch', send)
  try {
    const config = { name: '订单', appids: ['wx1'], expires_at: null }
    const pair = await createAccessKey('/tenants/1/access-keys', config)
    expect(pair.access_key).toBe(reply.access_key)
    expect(send).toHaveBeenCalledOnce()
    const [path, request] = send.mock.calls[0]
    const body = JSON.parse(String(request.body))
    expect(path).toBe('/api/v1/tenants/1/access-keys')
    expect(body).toEqual({ ...config, client_public_key: expect.any(String) })
    expect(JSON.stringify([path, request.body, Array.from(new Headers(request.headers)), reply])).not.toContain(pair.access_secret)
    const shared = server.computeSecret(body.client_public_key, 'base64')
    const secret = hkdfSync('sha256', shared, reply.access_key, 'wxcp-access-secret-v1', 32)
    expect(pair.access_secret).toBe(Buffer.from(secret).toString('base64url'))
  } finally { vi.unstubAllGlobals() }
})
