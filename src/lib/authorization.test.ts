import { expect, test, vi } from 'vitest'
import { captureAuthorization } from './authorization'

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
