// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { BrandProvider } from '../ui'
import { AccessKeys } from './AccessKeys'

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

const key = { name: '商城', id: '9007199254740993', access_key: 'ak_sample', appids: ['wx1', 'wx2'], expires_at: null, revoked_at: null, version: 1 }
vi.mock('../lib/useRequest', () => ({ useRequest: () => [{ status: 'success', data: { items: [
  key, { ...key, id: '2', allow_unionid: true, expires_at: '2020-01-01T00:00:00Z' }, { ...key, id: '3', revoked_at: '2020-02-01T00:00:00Z' },
] } }, vi.fn()] }))

it('列出可用、过期和吊销的密钥，吊销后不可再编辑', () => {
  const page = renderToStaticMarkup(<AccessKeys tid="100" accounts={[]} />)
  for (const label of ['page-heading', '序号', '小程序登录换码', '允许查询 UnionID', 'ak_sample', 'wx1', 'wx2', '永不过期', '已过期', '已吊销', '创建密钥']) expect(page).toContain(label)
  expect(page.match(/编辑/g)).toHaveLength(2)
  expect(page).not.toContain('Basic')
  expect(page).not.toContain('接口文档')
  expect(page).toContain('请联系平台管理员')
  expect(page).not.toContain('HMAC-SHA256')
  expect(page).not.toContain('access_secret')
})

it('服务商接口地址独立于官网文档，支持直接复制根地址', async () => {
  const data = { public_url: 'https://www.example.com', console_url: 'https://console.example.com',
    project_mcp_origin: 'https://mcp.example.com', integration_origin: 'https://api.example.com:8443' }
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ code: 200, data })))
  await act(async () => root.render(<BrandProvider><AccessKeys tid="100" accounts={[]} /></BrandProvider>))
  const origin = Array.from(document.querySelectorAll('.ant-typography')).find(el => el.textContent === data.integration_origin)
  expect(origin?.querySelector('.ant-typography-copy')).toBeTruthy()
  const link = document.querySelector<HTMLAnchorElement>('a[target="_blank"]')
  expect(link?.textContent).toContain('接口文档')
  expect(link?.href).toBe('https://www.example.com/docs/api/authorizer-access-token/')
})

const accounts = ['wx1', 'wx2'].map(appid => ({ appid, nick_name: appid, auth_status: 1, account_type: 2, head_img: '' }))
const click = (label: string) => act(async () => Array.from(document.querySelectorAll('button')).find(b => b.textContent.replace(/\s/g, '') === label)!.click())

it('新旧密钥默认关闭，编辑显式开启沿用已有账号和版本', async () => {
  const send = vi.fn().mockResolvedValue(Response.json({ code: 200 }))
  vi.stubGlobal('fetch', send)
  await act(async () => root.render(<AccessKeys tid="100" accounts={accounts} />))
  await click('创建密钥')
  expect(document.querySelector('[role=switch]')!.getAttribute('aria-checked')).toBe('false')
  const channels = () => Array.from(document.querySelectorAll<HTMLButtonElement>('[aria-label^=允许代发]'))
  expect(channels().map(b => b.getAttribute('aria-checked'))).toEqual(['false', 'false', 'false'])
  await click('取消')
  await click('编辑')
  const toggle = document.querySelector<HTMLButtonElement>('[aria-label="允许小程序登录换码"]')!
  expect(toggle.getAttribute('aria-checked')).toBe('false')
  await act(async () => toggle.click())
  await act(async () => channels()[1].click())
  await click('保存')
  expect(JSON.parse(send.mock.calls[0][1].body)).toEqual({ appids: key.appids, version: 1, name: '商城', expires_at: null, allow_code2session: true, allow_unionid: false,
    allow_subscribe_send: false, allow_oa_subscribe_send: true, allow_oa_template_send: false })
  await click('吊销')
  expect(document.querySelector('[role=dialog]')!.textContent).toContain('查询 UnionID')
})
