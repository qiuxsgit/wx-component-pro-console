// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, afterEach, it, expect, vi } from 'vitest'
import { MPMaterials, materialQuery } from './MPMaterials'

const item = { id: '9007199254740995', category: 'file', state: 'active', purpose: 'license', name: '证明.png', updated_at: '2026-12-23T02:00:00Z' }
let root: Root
const request = vi.fn(async (url: string, init: RequestInit) => {
  if (init.method === 'DELETE') return Response.json({ code: 409, message: '资料已停用，原件待清理' })
  if (url.endsWith('/' + item.id)) return Response.json({ code: 200, data: item })
  const data = url.endsWith('/' + item.id + '?impact=1') ? { ...item, applications: ['wxshown'], hidden: 3 } : { items: [item], total: 21, delete: true }
  return Response.json({ code: 200, data })
})
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  const style = window.getComputedStyle
  vi.stubGlobal('getComputedStyle', (el: Element) => style(el))
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
  vi.stubGlobal('fetch', request.mockClear())
  root = createRoot(document.body.appendChild(document.createElement('div')))
})
afterEach(async () => {
  await act(async () => root.unmount())
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})
async function open() {
  await act(async () => root.render(<MemoryRouter><MPMaterials tid="7" accounts={[]} /></MemoryRouter>))
}
async function click(label: string) {
  const el = [...document.querySelectorAll('button')].find(b => b.textContent.replaceAll(' ', '') === label)!
  el.focus()
  await act(async () => el.click())
  return el
}
it('仅查看隐藏删除，详情关闭后焦点回到查看按钮', async () => {
  request.mockResolvedValueOnce(Response.json({ code: 200, data: { items: [item], total: 1, delete: false } }))
  await open()
  expect(document.body.textContent).not.toContain('删除')
  const trigger = await click('查看')
  expect(document.querySelector('[role=dialog]')?.textContent).toContain('证明.png')
  await click('关闭')
  await act(async () => { await new Promise(r => setTimeout(r, 500)) })
  expect(document.activeElement).toBe(trigger)
})
it('删除前核对影响，包括不可见账号，待清理不显示成功', async () => {
  await open()
  await click('删除')
  expect(request.mock.calls.at(-1)![0]).toBe('/api/v1/tenants/7/filing-materials/9007199254740995?impact=1')
  const dialog = document.querySelector('[role=dialog]')!
  expect(dialog.textContent).toContain('wxshown')
  expect(dialog.textContent).toContain('另有 3 个')
  expect(dialog.textContent).toContain('微信')
  expect(dialog.textContent).toContain('重新提供')
  expect(request.mock.calls.some(([, init]) => init.method === 'DELETE')).toBe(false)
  await click('确认删除')
  expect(document.body.textContent).toContain('资料已停用，原件待清理')
  const [url, init] = request.mock.calls.find(([, init]) => init.method === 'DELETE')!
  expect(url).toBe('/api/v1/tenants/7/filing-materials/9007199254740995')
  expect(new Headers(init.headers).get('X-Workspace-Request')).toBe('1')
})
it('第二页从 21 起编号', async () => {
  await open()
  await act(async () => document.querySelector<HTMLElement>('.ant-pagination-item-2 [role=button]')!.click())
  expect(document.querySelector('.ant-table-tbody tr[data-row-key] td')?.textContent).toBe('21')
})
it('从申请筛选同主体、同负责人和用途，复数位去掉序号', () => {
  const refs = { subject: '76', applet_principal: '42', subject_principal: '43' }
  expect(materialQuery('applet_front', refs)).toEqual({ category: 'file', purpose: 'applet_front', subject_id: '76', person_id: '42' })
  expect(materialQuery('approval:1', refs)).toEqual({ category: 'file', purpose: 'approval', subject_id: '76' })
})

it('账号均缺字典权限时仍可选择手填代码录入主体资料', async () => {
  const mp = { appid: 'wxmini', account_type: 2, nick_name: '小店', head_img: '', auth_status: 1 }
  await act(async () => root.render(<MemoryRouter><MPMaterials tid="7" accounts={[mp]} manage /></MemoryRouter>))
  await act(async () => document.querySelector<HTMLElement>('[data-node-key=subject] [role=tab]')!.click())
  request.mockResolvedValueOnce(Response.json({ code: 403, message: '请补充微信权限集 18 或 156' }))
  await click('新增主体资料')
  expect(document.body.textContent).toContain('请补充微信权限集 18 或 156')
  await click('手填代码')
  const dialog = document.querySelector('[role=dialog]')!
  expect(dialog.querySelector('input[placeholder="微信单位性质代码"]')).not.toBeNull()
  expect(dialog.querySelector('input[placeholder="微信证件类型代码"]')).not.toBeNull()
  expect(dialog.querySelector('input[placeholder="微信省份代码"]')).not.toBeNull()
})
