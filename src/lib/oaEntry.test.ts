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

it.each([
  ['content', 'view=records&job=9007199254740993'], ['content', 'view=wechat-drafts'],
  ['fans', ''], ['analytics', ''], ['content', 'view=settings'], ['content', 'view=materials'], ['content', 'view=drafts'], ['editor', 'draft_id=9007199254740995'],
  ['editor', 'media_id=MM_a-B1'], ['editor', ''], ['menu', ''], ['auto-reply', ''],
] as const)('同源登录恢复 %s %s 的业务参数', (page, params) => {
  const query = params ? '?' + params : ''
  const path = oaEntryPath({ tid: '42', appid: 'wx', page, query })
  const target = readOAEntry(path.slice('/oa-entry'.length))
  expect(target).toBeTruthy()
  expect(oaPagePath(target!)).toBe('/oa/tenants/42/authorizers/wx/' + page + query)
})

it.each([
  'content&view=records&job=0', 'content&view=materials&job=3', 'content&view=records&view=drafts',
  'content&view=unknown', 'content&draft_id=3', 'editor&media_id=..%2f', 'editor&draft_id=9223372036854775808',
  'editor&draft_id=1&media_id=x', 'editor&draft_id=1&code=abc', 'menu&url=abc',
  'editor&draft_id=3&state=' + 'a'.repeat(64) + '&challenge=' + 'b'.repeat(64),
])('拒绝不属于目标页面的参数 %s', page => {
  expect(readOAEntry('?tid=42&appid=wx&page=' + page)).toBeNull()
})
