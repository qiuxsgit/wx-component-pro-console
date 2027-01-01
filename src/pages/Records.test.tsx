// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { it, expect, vi } from 'vitest'
import { OperationLogs } from './Records'

it('访问密钥按类型 3 筛选，用内部编号展示，未知结果不显示为失败', async () => {
  const computed = window.getComputedStyle
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('getComputedStyle', (element: Element) => computed(element))
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
  const row = { id: '1', actor_id: '9007199254740998', actor_type: 3, action: 'integration.messages.send', result: 2, error_code: 50203 }
  const request = vi.fn(async (url: string) => Response.json({ code: 200, data: { items: url.includes('actor_type=3') ? [row] : [], total: 1 } }))
  vi.stubGlobal('fetch', request)
  const root = createRoot(document.body.appendChild(document.createElement('div')))
  try {
    await act(async () => root.render(<OperationLogs workspace={{ tenant_id: '1', name: '工作空间', role: 'owner', status: 1, permissions: ['oplog.view'] }} />))
    await act(async () => { document.querySelector('[aria-label="操作者类型"]')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })) })
    await act(async () => [...document.querySelectorAll<HTMLElement>('.ant-select-item-option-content')].find(el => el.textContent === '访问密钥')!.click())
    const start = document.querySelector<HTMLInputElement>('input[placeholder="开始日期"]')!
    await act(async () => start.focus())
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(start, '2027-01-01')
      start.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => { start.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })) })
    await act(async () => document.querySelector<HTMLInputElement>('input[placeholder="结束日期"]')!.blur())
    await act(async () => [...document.querySelectorAll('button')].find(el => el.textContent.replace(/\s/g, '') === '查询')!.click())
    const params = new URL(request.mock.lastCall![0], 'https://localhost').searchParams
    expect(params.get('from')).toBe(new Date('2027-01-01T00:00:00').toISOString())
    expect(params.get('to')).toBe('')
    expect(document.body.textContent).toContain('访问密钥 · ' + row.actor_id)
    expect(document.body.textContent).toContain('结果未知')
  } finally {
    await act(async () => root.unmount())
    vi.unstubAllGlobals()
  }
})
