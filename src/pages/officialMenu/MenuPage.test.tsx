import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { expect, it, vi } from 'vitest'
import type { MenuDraft, MenuLive, MenuState } from '../../lib/officialMenu'
import { draftView, importOperation, isFrozen, MenuPage } from './MenuPage'
import { MatchResult, resolution } from './MenuDialogs'

const draft: MenuDraft = { kind: 'default', id: '12', version: 1, name: '默认菜单', button: [{ name: '入口', type: 'click', key: 'x' }] }
const state: MenuState = { drafts: [draft] }
const live: MenuLive = { revision: 'r', menu: { button: draft.button } }
vi.mock('../../lib/useRequest', () => ({ useRequest: (path: string | null) => [
  { status: 'success', data: path?.endsWith('/drafts') ? state : path?.endsWith('/live') ? live : { tags: [], items: [] } }, vi.fn(),
] }))
function page(permissions: string[], auth_status = 1) {
  return renderToStaticMarkup(<MemoryRouter><MenuPage
    workspace={{ tenant_id: '1', name: '工作空间', role: 'user', status: 1, permissions }}
    account={{ appid: 'wx', nick_name: '账号', head_img: '', account_type: 1, auth_status }}
    onReauthorize={vi.fn()} /></MemoryRouter>)
}

it('按角色和授权状态开放操作', () => {
  expect(page([])).not.toMatch(/保存草稿|发布到微信|测试匹配|删除草稿/)
  expect(page(['oa.menu.manage'])).toContain('保存草稿')
  expect(page(['oa.menu.manage'])).not.toContain('发布到微信')
  expect(page(['oa.menu.publish'])).toContain('发布到微信')
  expect(page(['oa.menu.publish'])).not.toContain('保存草稿')
  const expired = page(['oa.menu.manage', 'authorizer.authorize'], 0)
  expect(expired).toContain('重新授权')
  expect(expired).toContain('保存草稿')
})

it('待核对的草稿被冻结，发布者可核对', () => {
  state.pending = { id: '44', action: 'publish', draft }
  const html = page(['oa.menu.manage', 'oa.menu.publish'])
  expect(html).toContain('核对结果')
  expect(html).not.toContain('删除草稿')
  state.pending = undefined
})

it('核对时识别唯一新增菜单、并存、已删除和转移', () => {
  const conditional = { ...draft, kind: 'conditional' as const, matchrule: { tag_id: '99' } }
  const pending = { id: '11', action: 'publish', draft: conditional, old_id: '1', before: ['1'] }
  const online = { ...live, conditionalmenu: ['1', '2'].map(menuid => ({ ...conditional, menuid })) }
  expect(resolution(pending, online)).toEqual({ actions: ['keep', 'cleanup'], newID: '2' })
  const known = { ...pending, new_id: '2' }
  const changed = { ...conditional, menuid: '2', unsupported: true }
  expect(resolution(known, { ...live, conditionalmenu: [online.conditionalmenu[0], changed] })).toEqual({ actions: ['keep', 'cleanup'], newID: '2', changed: true })
  expect(resolution(known, { ...live, conditionalmenu: [changed] }).actions).toEqual(['verify'])
  expect(resolution(pending, { ...live, conditionalmenu: [changed] }).actions).toEqual(['release'])
  expect(resolution({ ...pending, transferred: true }, online).actions).toEqual(['release'])
  expect(resolution({ ...pending, action: 'delete' }, live).actions).toEqual(['verify'])
  expect(resolution(pending, live).actions).toEqual(['release'])
})

it('保存冲突仍展示本次输入，明确重载后使用最新版本', () => {
  const local = { ...draft, button: [{ name: '本次输入' }] }
  const latest = { ...draft, version: 2 }
  expect(draftView(latest, local)).toEqual({ draft: local, conflict: true })
  expect(draftView(undefined, local)).toEqual({ draft: local, conflict: true })
  expect(draftView(latest)).toEqual({ draft: latest, conflict: false })
  expect(draftView(undefined, { ...local, id: undefined, version: 0 }).conflict).toBe(false)
})

it('匹配结果按微信两级顺序给出动作和目标，不推断菜单名', () => {
  const html = renderToStaticMarkup(<MatchResult button={[{ name: '服务', sub_button: [
    { name: '详情', type: 'view', url: 'https://example.com' }, { name: '帮助', type: 'click', key: 'HELP' },
  ] }]} />)
  expect(html).toMatch(/服务.*详情.*跳转网页.*example.com.*帮助.*事件点击.*HELP/)
  expect(html).not.toContain('默认菜单')
})

it('待核对期间仅冻结关联目标，转移标记不锁定当前空间草稿', () => {
  const current = { ...draft, menuid: '91' }
  const pending = { id: '21', action: 'delete', old_id: '91' }
  expect(isFrozen(pending, current)).toBe(true)
  expect(isFrozen(pending, { ...current, menuid: '92' })).toBe(false)
  expect(isFrozen({ id: '23', action: 'clear' })).toBe(true)
  expect(isFrozen({ id: '24', transferred: true }, current)).toBe(false)
})

it('覆盖已有草稿时仅提交当前线上摘要和关联草稿版本', () => {
  const online = { button: draft.button, menuid: '999999999999999991', matchrule: { tag_id: '2' } }
  expect(importOperation('rev', online, 'conditional', { ...draft, name: '会员' })).toEqual({
    revision: 'rev', id: '12', version: 1, name: '会员', kind: 'conditional', menuid: online.menuid,
  })
  expect(importOperation('rev', online, 'conditional').name).toContain(online.menuid)
})
