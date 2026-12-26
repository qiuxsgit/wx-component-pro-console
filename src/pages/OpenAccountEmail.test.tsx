// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { OpenAccountEmail } from './OpenAccountEmail'
import type { OpenAccountRow, OpenGroup } from '../lib/openAccounts'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

let root: ReturnType<typeof createRoot>
beforeEach(() => {
  const computed = window.getComputedStyle
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('getComputedStyle', (element: Element) => computed(element))
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
  vi.stubGlobal('fetch', vi.fn())
  root = createRoot(document.body.appendChild(document.createElement('div')))
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.unstubAllGlobals()
})

const group: OpenGroup = { id: '1', name: '会员', open_appid: 'wxOpen', source: 'created', checked_at: '2026-12-26' }
const account: OpenAccountRow = { ...group, appid: 'wxA', state: 'bound', allowed: true, check_failed: false,
  name: '商城', account_type: 1, service_type: 2, head_img: '', principal_name: '', actions: [] }
const invalid: OpenAccountRow[] = [
  { ...account, state: 'pending' }, { ...account, checked_at: null }, { ...account, check_failed: true },
  { ...account, allowed: false }, { ...account, open_appid: 'wxOther' },
].map((a, i) => ({ ...a, appid: 'wxHidden' + i } as OpenAccountRow))

it('只按可见已核实账号切换微信官方菜单，不收集凭据或写入完成状态', async () => {
  const close = vi.fn()
  const accounts = [account, { ...account, appid: 'wxB', account_type: 2 }, { ...account, appid: 'wxC', service_type: 0 }, ...invalid]
  await act(async () => root.render(<OpenAccountEmail group={group} accounts={accounts} onClose={close} />))
  expect(document.body.textContent).toContain('基本配置')
  expect(document.querySelector('input[type=password], input[type=email]')).toBeNull()
  const links = Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href]'))
  expect(links.map(a => a.href)).toEqual(expect.arrayContaining(['https://mp.weixin.qq.com/', 'https://open.weixin.qq.com/']))
  for (const a of links) {
    expect(a.target).toBe('_blank')
    expect(a.rel).toBe('noopener noreferrer')
    expect(a.search).toBe('')
  }
  for (const [id, menu] of [['wxB', '关联设置'], ['wxC', '基本配置']]) {
    await act(async () => { document.querySelector('.ant-select')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })) })
    expect(document.body.textContent).not.toContain('wxHidden')
    await act(async () => Array.from(document.querySelectorAll<HTMLElement>('.ant-select-item-option')).find(e => e.textContent.includes(id))!.click())
    expect(document.querySelector('[role=dialog]')!.textContent).toContain(menu)
    expect(document.querySelector('[role=dialog]')!.textContent).toContain(id)
  }
  await act(async () => document.querySelector<HTMLButtonElement>('.ant-modal-close')!.click())
  expect(close).toHaveBeenCalledOnce()
  expect(fetch).not.toHaveBeenCalled()
})

it('没有可用绑定时不跳转', async () => {
  await act(async () => root.render(<OpenAccountEmail group={group} accounts={invalid} onClose={vi.fn()} />))
  expect(document.querySelector('a[href]')).toBeNull()
  expect(document.body.textContent).toContain('先绑定或核实')
})
