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

it('个人令牌登录后恢复页签，拒绝夹带额外参数', () => {
  const path = '/tenants/12/settings/profile'
  expect(loginReturnPath(path, '?tab=tokens')).toBe(path + '?tab=tokens')
  expect(loginReturnPath(path, '?tab=tokens&url=other')).toBe(path)
})

it('工作台登录仅保留令牌页的单个合法确认码', () => {
  const path = '/tenants/12/settings/profile'
  const query = '?tab=tokens&mcp_confirm=ABCDEFGHIJKLMNOPQRSTUVWXYZ'
  expect(loginReturnPath(path, query)).toBe(path + query)
  for (const value of ['?mcp_confirm=x', '?tab=tokens&mcp_confirm=short', query + '&mcp_confirm=y', query + '&url=other', query + '%2F']) {
    expect(loginReturnPath(path, value)).toBe(path)
  }
})
