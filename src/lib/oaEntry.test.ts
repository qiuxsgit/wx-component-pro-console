import { describe, expect, it } from 'vitest'
import { oaEntryPath, oaPagePath, readOAEntry } from './oaEntry'

describe('公众号工作台中转', () => {
  it('只用受限的账号和页名恢复回跳', () => {
    const target = { tid: '42', appid: 'wx_test', page: 'access-keys' } as const
    expect(oaEntryPath(target)).toBe('/oa-entry?tid=42&appid=wx_test&page=access-keys')
    expect(readOAEntry('?tid=42&appid=wx_test&page=access-keys')).toEqual(target)
    expect(oaPagePath(target)).toBe('/oa/tenants/42/authorizers/wx_test/access-keys')
  })
  it.each([
    '?tid=42&appid=wx&page=//other.example', '?tid=42&appid=wx%2F..&page=overview',
    '?tid=42&tid=43&appid=wx&page=overview', '?tid=0&appid=wx&page=overview',
    '?tid=42&appid=wx&page=overview&returnUrl=https://other.example',
  ])('拒绝无效中转 %s', search => expect(readOAEntry(search)).toBeNull())
})

it('跨域回跳只接受完整且唯一的浏览器挑战', () => {
  const state = 'a'.repeat(64), challenge = 'b'.repeat(64)
  const base = '?tid=42&appid=wx_test&page=docs'
  const search = `${base}&state=${state}&challenge=${challenge}`
  expect(readOAEntry(search)).toEqual({ tid: '42', appid: 'wx_test', page: 'docs', state, challenge })
  expect(readOAEntry(`${base}&state=${state}`)).toBeNull()
  expect(readOAEntry(`${search}&state=${state}`)).toBeNull()
  expect(readOAEntry(`${search}&url=https://other.example`)).toBeNull()
  expect(readOAEntry(`${base}&state=x&challenge=${challenge}`)).toBeNull()
})
