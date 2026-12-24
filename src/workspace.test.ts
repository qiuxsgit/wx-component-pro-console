import { expect, it } from 'vitest'
import { loginReturnPath } from './workspace'

it.each(['menu', 'auto-reply', 'content', 'content/editor'])('旧运营路径 %s 登录时不改写为公众号交接', detail => {
  const path = '/tenants/100/authorizers/wx123/' + detail
  expect(loginReturnPath(path, '?draft_id=45')).toBe(path)
})

it('登录仅保留有效的公众号交接参数', () => {
  const search = '?tid=1&appid=wx&page=content%2Frecords&job=45'
  expect(loginReturnPath('/oa-entry', search)).toBe('/oa-entry' + search)
  expect(loginReturnPath('/oa-entry', '?tid=1&appid=wx&page=content')).toBe('/')
  expect(loginReturnPath('/tenants/1/authorizers/return', '?code=secret')).toBe('/')
})
