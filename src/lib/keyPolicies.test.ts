import { expect, it } from 'vitest'
import { parseBindings, parseDocument, serializeBindings, serializeDocument, type KeyDocument } from './keyPolicies'

const mixed: KeyDocument = { Version: '1', Statement: [
  { Effect: 'Allow', Action: ['mp:MessageTarget', 'oa:SendTemplateMessage'] },
  { Effect: 'Deny', Action: ['oa:SendTemplateMessage'] },
] }
const pairs = [{ policy_code: 'One', appids: ['wxA', 'wxB'] }, { policy_code: 'Two', appids: ['wxA'] }]

it('保留语句内顺序、跨语句操作和跨策略账号', () => {
  expect(parseDocument(serializeDocument(mixed))).toEqual(mixed)
  expect(parseBindings(serializeBindings(pairs))).toEqual(pairs)
  expect(JSON.parse(serializeBindings(pairs))).toEqual({ bindings: pairs })
})

it.each([
  '{\n "Version":"1","\\u0056ersion":"1","Statement":[]}',
  '{"Version":"1","Statement":[{"Effect":"Deny","Effect":"Allow","Action":["a"]}]}',
  '{"Version":"1","Statement":[{"Effect":"allow","Action":["a"]}]}',
  '{"Version":"1","Statement":[{"Effect":"Allow","Action":["a","a"]}]}',
  '{"Version":"1","Statement":[{"Effect":"Allow","Action":[1]}]}',
  '{"Version":"1","Statement":[{"Effect":"Allow","Action":["a"],"Condition":null}]}',
  '{"Version":1,"Statement":[]}',
  '{"Version":"1","Statement":[],}',
  '{"Version":"1",/*comment*/"Statement":[]}',
  '{"Version":"1","Statement":[]} true',
])('非法正文不能作为草稿 %s', text => {
  expect(() => parseDocument(text, { draft: true })).toThrow(/行.*列/)
})

it('重复键定位到第二处，操作目录按代码精确匹配', () => {
  expect(() => parseDocument('{\n "Version":"1",\n "Version":"1","Statement":[]}')).toThrow(/第 3 行.*第 2 列.*重复/)
  const actions = [{ code: 'mp:MessageTarget' }, { code: 'oa:SendTemplateMessage' }]
  expect(parseDocument(serializeDocument(mixed), { actions })).toEqual(mixed)
  expect(() => parseDocument(serializeDocument(mixed).replace('mp:', 'MP:'), { actions })).toThrow(/权限/)
})

it.each([
  '{"bindings":[{"policy_code":"One","appids":["a"],"appids":["b"]}]}',
  '{"bindings":[{"policy_code":"One","appids":["a","a"]}]}',
  '{"bindings":[{"policy_code":"One","appids":["a"]},{"policy_code":"One","appids":["b"]}]}',
  '{"bindings":[{"policy_code":"One","appids":null}]}',
  '{"bindings":[],"other":[]}',
])('绑定拒绝重复或非法项 %s', text => {
  expect(() => parseBindings(text, { draft: true })).toThrow(/行.*列/)
})

it('按策略限制账号范围及策略代码', () => {
  const text = serializeBindings(pairs)
  const scope = new Map([['One', new Set(['wxA', 'wxB'])], ['Two', new Set(['wxA'])]])
  expect(parseBindings(text, { scope })).toEqual(pairs)
  expect(() => parseBindings(text.replace('One', 'one'), { scope })).toThrow(/策略/)
  expect(() => parseBindings(serializeBindings([{ policy_code: 'Two', appids: ['wxB'] }]), { scope })).toThrow(/AppID/)
})

it('空集合仅在草稿中可用', () => {
  const text = '{"Version":"1","Statement":[{"Effect":"Allow","Action":[]}]}'
  expect(parseDocument(text, { draft: true }).Statement[0].Action).toEqual([])
  expect(() => parseDocument(text)).toThrow()
  for (const input of [[], [{ policy_code: 'One', appids: [] }]]) {
    expect(parseBindings(serializeBindings(input), { draft: true })).toEqual(input)
    expect(() => parseBindings(serializeBindings(input))).toThrow()
  }
})
