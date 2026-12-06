import { expect, test, vi } from 'vitest'
import { authorizationType, captureAuthorization } from './authorization'

test('removes one-time parameters immediately and keeps the authorizing workspace from the path', () => {
  const clean = vi.fn()
  const url = new URL('https://console.example/tenants/9223372036854775807/authorizers/return?state=opaque&auth_code=once')
  expect(captureAuthorization(url, clean)).toEqual({ tid: '9223372036854775807', state: 'opaque', code: 'once' })
  expect(clean).toHaveBeenCalledOnce()
  expect(clean).toHaveBeenCalledWith('/tenants/9223372036854775807/authorizers/return')
})

test('ignores authorization-shaped query parameters away from the callback route', () => {
  const clean = vi.fn()
  expect(captureAuthorization(new URL('https://console.example/login?state=other&auth_code=other'), clean)).toBeUndefined()
  expect(clean).not.toHaveBeenCalled()
})

test('uses the existing WeChat authorization type for each account kind', () => {
  expect(authorizationType('小程序')).toBe(2)
  expect(authorizationType('公众号')).toBe(1)
  expect(authorizationType('服务号')).toBe(1)
  expect(authorizationType('公众号类')).toBe(1)
})
