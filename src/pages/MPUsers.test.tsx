// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { beforeEach, afterEach, it, expect, vi } from 'vitest'
import { MPUsers } from './MPUsers'

const path = '/tenants/7/authorizers/wxA'
const user = { openid: 'oAb', unionid: 'uCd', first_seen_at: '2026-12-30T01:00:00Z', last_seen_at: '2026-12-30T02:00:00Z', exchange_count: 3 }
const request = vi.fn(async (_url: string, init: RequestInit) => {
  const { openid, page } = JSON.parse(String(init.body))
  const items = openid ? [] : page === 1 ? [user] : [{ ...user, openid: 'oNew', unionid: '', exchange_count: 1 }]
  return Response.json({ code: 200, data: { total: openid ? 0 : 17, items } })
})
let root: Root
let resize: (height: number) => void
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class {
    constructor(private fn: ResizeObserverCallback) {}
    observe(el: HTMLElement) {
      if (!el.classList.contains('mp-users-scroll')) return
      resize = height => this.fn([{ contentRect: { height } } as ResizeObserverEntry], this as ResizeObserver)
      resize(663)
    }
    unobserve() {}
    disconnect() {}
  })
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
it('按可用高度分页，身份可复制，缺少 UnionID 时保留用户，按完整 OpenID 查询', async () => {
  await act(async () => root.render(<MPUsers path={path} />))
  const last = () => request.mock.calls.at(-1)!
  expect(last()[0]).toBe('/api/v1' + path + '/users/list')
  expect(JSON.parse(String(last()[1].body))).toMatchObject({ page: 1, page_size: 16 })
  expect(document.querySelector('tbody')!.textContent).toContain('uCd')
  expect(document.querySelectorAll('tbody .ant-typography-copy')).toHaveLength(2)
  await act(async () => document.querySelector<HTMLElement>('.ant-pagination-item-2 a')!.click())
  expect(document.querySelector('tbody td')!.textContent).toBe('17')
  expect(document.querySelector('tbody')!.textContent).toContain('oNew—')
  await act(async () => resize(38 * 13))
  expect(JSON.parse(String(last()[1].body))).toMatchObject({ page: 2, page_size: 12 })
  const input = document.querySelector<HTMLInputElement>('input[placeholder="输入完整 OpenID"]')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'oQuery')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await act(async () => Array.from(document.querySelectorAll('button')).find(b => b.textContent.replace(/\s/g,'') === '查询')!.click())
  expect(JSON.parse(String(last()[1].body))).toMatchObject({ page: 1, openid: 'oQuery' })
  expect(last()[0]).not.toContain('oQuery')
  expect(document.body.textContent).toContain('没有找到匹配的用户')
})
