// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { expect, it, vi } from 'vitest'
import { WorkspaceApplication } from './workspace'
import { api } from './lib/api'

vi.mock('./lib/api', async original => ({ ...await original<typeof import('./lib/api')>(), api: vi.fn() }))

it('从公众号工作台退出时先确认，取消不注销会话', async () => {
  const computedStyle = window.getComputedStyle.bind(window)
  vi.stubGlobal('getComputedStyle', (element: Element) => computedStyle(element))
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal('matchMedia', () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }))
  vi.mocked(api).mockResolvedValueOnce({ account_id: '7', phone: '13800000000' }).mockImplementation(() => new Promise(() => {}))
  const router = createMemoryRouter([{ path: '*', element: <WorkspaceApplication /> }], {
    initialEntries: ['/tenants/10/workbench?logout=1'],
  })
  const root = createRoot(document.createElement('div'))
  try {
    await act(async () => root.render(<RouterProvider router={router} />))
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('退出登录')
    await act(async () => document.querySelector<HTMLButtonElement>('.ant-modal-footer button')!.click())
    expect(router.state.location.search).toBe('')
    expect(vi.mocked(api).mock.calls.map(([path]) => path)).not.toContain('/auth/logout')
  } finally {
    act(() => root.unmount())
    router.dispose()
    vi.unstubAllGlobals()
  }
})
