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

it('登录后保留旧令牌链接，拒绝夹带额外参数', () => {
  const path = '/tenants/12/settings/profile'
  expect(loginReturnPath(path, '?tab=tokens')).toBe(path + '?tab=tokens')
  const reversed = '?mcp_confirm=ABCDEFGHIJKLMNOPQRSTUVWXYZ&tab=tokens'
  expect(loginReturnPath(path, reversed)).toBe(path + reversed)
  expect(loginReturnPath(path, '?tab=tokens&url=other')).toBe(path)
  expect(loginReturnPath(path, '?tab=tokens&tab=tokens')).toBe(path)
})

it.each([
  ['/tenants/12/settings/profile', '?tab=tokens&'],
  ['/tenants/12/mcp-tokens', '?'],
])('登录回跳 %s 仅保留单个合法确认码', (path, prefix) => {
  const query = prefix + 'mcp_confirm=ABCDEFGHIJKLMNOPQRSTUVWXYZ'
  expect(loginReturnPath(path, query)).toBe(path + query)
  for (const value of [prefix + 'mcp_confirm=short', query + '&mcp_confirm=y', query + '&url=other', query + '%2F']) {
    expect(loginReturnPath(path, value)).toBe(path)
  }
})
