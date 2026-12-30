import { expect, test, vi } from 'vitest'
import { captureRegistrationReturn, confirmRegistration, registrationHistoryPath, type RegistrationAttempt } from './miniProgramRegistration'

const { request, notify } = vi.hoisted(() => ({ request: vi.fn(), notify: vi.fn() }))
vi.mock('./api', () => ({ api: request }))
vi.mock('./authorization', () => ({ notifyAuthorized: notify }))

test('cleans callback before retaining one-time parameters and preserves large IDs', () => {
  const replace = vi.fn()
  const root = 'https://console.example/tenants/9223372036854775807/mini-program-registration/9007199254740995'
  expect(captureRegistrationReturn(new URL(root + '?state=opaque&ticket=once'), replace))
    .toEqual({ tid: '9223372036854775807', id: '9007199254740995', state: 'opaque', ticket: 'once' })
  expect(replace).toHaveBeenCalledWith('/tenants/9223372036854775807/mini-program-registration/9007199254740995')
  expect(captureRegistrationReturn(new URL(root), replace)).toBeUndefined()
  expect(captureRegistrationReturn(new URL(root + '?ticket=unbound'), replace)).toBeUndefined()
  expect(replace).toHaveBeenCalledTimes(2)
})

test('shares confirmation across mounts and announces the application in its original workspace', async () => {
  const callback = { tid: '100', id: '9007199254740995', state: 'once', ticket: 'ticket' }
  const attempt: RegistrationAttempt = { id: callback.id, status: 'succeeded', verification: 'unverified',
    kind: 'official', actor_name: '经办人', source_name: '示例公众号', source_appid: 'wxsource', created_at: '2026-12-06T13:50:00Z', expires_at: '2026-12-06T14:00:00Z', appid: 'wxnew' }
  request.mockResolvedValueOnce(attempt)
  const first = confirmRegistration(callback)
  expect(confirmRegistration({ ...callback })).toBe(first)
  await expect(first).resolves.toEqual(attempt)
  expect(request).toHaveBeenCalledOnce()
  expect(request).toHaveBeenCalledWith('/tenants/100/mini-program-registrations/9007199254740995/confirm',
    { method: 'POST', body: { state: 'once', ticket: 'ticket' } })
  expect(notify).toHaveBeenCalledWith('100', 'wxnew', callback.id)
})

test('requires an explicit retry after a failure to reach the confirmation endpoint', async () => {
  const callback = { tid: '100', id: '3', state: 'state', ticket: 'ticket' }
  const initial = request.mock.calls.length
  request.mockRejectedValueOnce(new Error('timeout')).mockResolvedValueOnce({ id: callback.id, status: 'processing' })
  await expect(confirmRegistration(callback)).rejects.toThrow('timeout')
  await expect(confirmRegistration(callback)).rejects.toThrow('timeout')
  expect(request).toHaveBeenCalledTimes(initial + 1)
  await expect(confirmRegistration(callback, true)).resolves.toMatchObject({ status: 'processing' })
  expect(request).toHaveBeenCalledTimes(initial + 2)
})

test('注册记录按筛选条件和当前页请求，保留字符串编号', () => {
  const path = registrationHistoryPath('100', 3, { keyword: ' 9007199254740995 ', kind: 'personal', status: 'contact_platform' })
  expect(path).toBe('/tenants/100/mini-program-registrations?limit=10&offset=20&keyword=9007199254740995&kind=personal&status=contact_platform')
})
