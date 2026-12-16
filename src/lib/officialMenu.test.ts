import { expect, test } from 'vitest'
import { moveMenu, changeAction, menuBytes, validateMenu, type MenuDraft } from './officialMenu'

const buttons = [{ name: 'A', sub_button: [{ name: 'a' }, { name: 'b' }] }, { name: 'B' }]
test('moveMenu 整组移动时跟随当前子项', () => {
  expect(moveMenu(buttons, [0, 1], [0], [1])).toEqual({ button: [buttons[1], buttons[0]], selected: [1, 1] })
  expect(moveMenu(buttons, [0], [1], [0]).selected).toEqual([1])
})
test('moveMenu 子项同父排序，拒绝跨父、跨层和原位操作', () => {
  expect(moveMenu(buttons, [0, 1], [0, 0], [0, 1]).selected).toEqual([0, 0])
  expect(moveMenu(buttons, [0], [0, 0], [1, 0]).button).toBe(buttons)
  expect(moveMenu(buttons, [0], [0, 0], [1]).button).toBe(buttons)
  expect(moveMenu(buttons, [0], [1], [1]).button).toBe(buttons)
})
test('重选保留输入，切换清理动作字段', () => {
  const b = { name: '入口', type: 'miniprogram', appid: 'wx', url: 'https://example.org', pagepath: 'home' }
  expect(changeAction(b, b.type)).toBe(b)
  expect(changeAction(b, 'click')).toEqual({ name: '入口', type: 'click' })
})
const draft: MenuDraft = { name: '会员', kind: 'conditional', version: 0, button: [{ name: '入口', type: 'click', key: 'a' }] }
test('不限可暂存，发布需匹配条件', () => {
  expect(validateMenu(draft, false)).toBeUndefined()
  expect(validateMenu(draft, true)?.field).toBe('tag_id')
  expect(validateMenu({ ...draft, matchrule: { client_platform_type: '2' } }, true)).toBeUndefined()
})
test('UTF-8 名称上限与事件字段定位', () => {
  expect(menuBytes('微信🙂')).toBe(10)
  expect(validateMenu({ ...draft, button: [{ name: '一二三四五六' }] }, false)?.field).toBe('name')
  expect(validateMenu({ ...draft, button: [{ name: 'A', sub_button: [{ name: 'B', type: 'click', key: 'x'.repeat(129) }] }] }, false)).toMatchObject({ field: 'key', path: [0, 0] })
})
