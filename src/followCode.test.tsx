// @vitest-environment jsdom
import { act, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { FollowWeChat } from './ui'

vi.mock('antd', () => ({
  Button: ({ onClick }: { onClick: () => void }) => <button onClick={onClick} />,
  Modal: ({ open, children }: { open: boolean; children: ReactNode }) => open ? children : null,
  Typography: { Text: ({ children }: { children: ReactNode }) => children },
}))
afterEach(() => vi.unstubAllGlobals())

it('刷新已失效的二维码签名地址一次，持续失败时保留提示', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const fetch = vi.fn(async () => Response.json({ code: 200, data: { wechat_qrcode_url: 'https://files.example/new' } }))
  vi.stubGlobal('fetch', fetch)
  const host = document.createElement('div')
  const root = createRoot(host)
  try {
    await act(async () => root.render(<FollowWeChat wechat={{ name: '测试', url: 'https://files.example/old', guide: '' }} />))
    await act(async () => host.querySelector('button')!.click())
    expect(fetch).not.toHaveBeenCalled()
    await act(async () => { host.querySelector('img')!.dispatchEvent(new Event('error')) })
    expect(host.querySelector('img')?.src).toBe('https://files.example/new')
    await act(async () => { host.querySelector('img')!.dispatchEvent(new Event('error')) })
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(host.textContent).toContain('二维码加载失败')
  } finally {
    await act(async () => root.unmount())
  }
})
