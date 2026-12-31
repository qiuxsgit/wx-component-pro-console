// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { createMemoryRouter, MemoryRouter, Routes, Route, RouterProvider } from 'react-router-dom'
import { MiniProgramRegistrationPage } from './pages/MiniProgramRegistration'
import { afterEach, expect, it, vi } from 'vitest'
import { api } from './lib/api'
import { WorkspaceApplication } from './workspace'

vi.mock('./lib/api', async original => ({ ...await original<typeof import('./lib/api')>(), api: vi.fn() }))

function setup() {
  const computed = window.getComputedStyle.bind(window)
  vi.stubGlobal('getComputedStyle', (element: Element) => computed(element))
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
  vi.stubGlobal('scrollTo', vi.fn())
}

async function workspace(path: string, permissions: string[], role = 'admin') {
  setup()
  const detail = { tenant_id: '10', role, name: '示例空间', status: 1, permissions }
  vi.mocked(api).mockImplementation(async request => {
    if (request === '/auth/me') return { account_id: '7', phone: '13800000000' }
    if (request === '/tenants') return [detail]
    if (request === '/tenants/10') return detail
    if (request.includes('/mini-program-registrations?')) return { items: [], total: 0 }
    return new Promise(() => {})
  })
  const router = createMemoryRouter([{ path: '*', element: <WorkspaceApplication /> }], { initialEntries: ['/tenants/10/' + path] })
  const host = document.createElement('div')
  const root = createRoot(host)
  await act(async () => root.render(<RouterProvider router={router} />))
  const nav = host.querySelector('nav')!.textContent
  const main = host.querySelector('main')!.textContent
  const add = host.querySelector<HTMLButtonElement>('[aria-label="添加账号"]')
  if (add) await act(async () => add.click())
  const dialog = document.querySelector('[role="dialog"]')?.textContent
  act(() => root.unmount())
  router.dispose()
  return { nav, main, dialog, requests: vi.mocked(api).mock.calls.map(([url]) => url) }
}
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks() })

it('微信工作台不在空间侧栏重复提供公众号运营入口', async () => {
  const { nav } = await workspace('workbench', ['oa.content.manage'], 'owner')
  expect(nav).toContain('工作台')
  expect(nav).not.toContain('公众号运营')
})

it.each(['open-accounts', 'mini-program-registration/123'])('只有账号授权权限，隐藏入口并阻止直达 %s', async path => {
  const { nav, main, dialog, requests } = await workspace(path, ['authorizer.authorize'])
  expect(nav).not.toMatch(/开放平台账号|注册小程序/)
  expect(dialog).toContain('添加微信账号')
  expect(dialog).not.toContain('注册小程序')
  expect(main).toContain('返回工作台')
  expect(requests.join()).not.toMatch(/open-accounts|mini-program-registration/)
})

it('只有注册权限即可发起三种注册，选择来源前不加载公众号', async () => {
  const { nav, main, requests } = await workspace('mini-program-registration', ['mp.registration.manage'])
  expect(nav).toContain('注册小程序')
  expect(nav).not.toContain('开放平台账号')
  for (const title of ['企业注册', '个人注册', '复用公众号主体']) expect(main).toContain(title)
  expect(requests.join()).not.toContain('registration-sources')
})

it('所有者默认拥有两项权限', async () => {
  const { nav, dialog } = await workspace('mini-program-registration', ['authorizer.authorize'], 'owner')
  expect(nav).toContain('注册小程序')
  expect(nav).toContain('开放平台账号')
  expect(dialog).toContain('注册小程序')
})

const base = '/tenants/10/mini-program-registrations'
const actor = { account_id: '7', phone: '13800000000', nickname: '办理人', has_password: true }
const space = { tenant_id: '10', role: 'admin' as const, name: '示例空间', status: 1, permissions: ['mp.registration.manage'] }
const sample = { id: '9007199254740995', kind: 'official', status: 'awaiting_confirmation', source_name: '示例公众号',
  created_at: '2026-12-06T13:50:00Z', expires_at: '2026-12-06T14:00:00Z', actor_name: '平台经办人' }

it('公众号核验回跳后只接续指定申请，不重复创建或提交票据', async () => {
  setup()
  let resumed = false
  vi.mocked(api).mockImplementation(async request => {
    if (request.includes('?')) return { items: [sample], total: 1 }
    if (request.endsWith('/resume')) resumed = true
    return resumed ? { ...sample, status: 'processing' } : { ...sample, can_resume: true }
  })
  const host = document.createElement('div')
  const root = createRoot(host)
  try {
    await act(async () => root.render(<MemoryRouter initialEntries={['/tenants/10/mini-program-registration/' + sample.id]}>
      <Routes><Route path="/tenants/:tid/mini-program-registration/:attemptId" element={
        <MiniProgramRegistrationPage workspace={space} actor={actor} accounts={[]} />} /></Routes>
    </MemoryRouter>))
    expect(vi.mocked(api).mock.calls.filter(([, options]) => options?.method === 'POST')).toEqual([
      [base + '/' + sample.id + '/resume', { method: 'POST' }],
    ])
    expect(host.textContent).toContain('微信处理中')
    expect(host.textContent).toContain('平台经办人')
    expect(host.textContent).not.toContain('取消本次注册')
  } finally { act(() => root.unmount()) }
})

it.each([
  { kind: 'personal', title: '个人注册', fields: { wxuser: 'demo_123' } },
  { kind: 'enterprise', title: '企业注册', fields: { name: '企业名称', code: '91330100DEMO123456', legal_persona_name: '法人', legal_persona_wechat: 'demo_123' } },
  { kind: 'official', title: '复用公众号主体', fields: {} },
])('$title 先核对经办人和空间，确认后只发送本方式的资料', async ({ title, kind, fields }) => {
  setup()
  const replace = vi.fn()
  vi.stubGlobal('open', vi.fn(() => ({ location: { replace }, close: vi.fn() })))
  vi.mocked(api).mockImplementation(async request => {
    if (request.includes('?')) return { items: [], total: 0 }
    if (request.endsWith('-sources')) return { items: [{ appid: 'wxsource', nick_name: '公众号', service_type: 2 }] }
    const attempt = { ...sample, kind, status: 'processing' }
    return request === base ? { attempt, url: kind === 'official' ? 'https://example.com/verify' : undefined } : attempt
  })
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  try {
    await act(async () => root.render(<MemoryRouter initialEntries={['/tenants/10/mini-program-registration']}>
      <Routes><Route path="/tenants/:tid/mini-program-registration/:attemptId?" element={
        <MiniProgramRegistrationPage workspace={space} actor={actor} accounts={[]} />} /></Routes>
    </MemoryRouter>))
    await act(async () => host.querySelector<HTMLButtonElement>('.registration-choices .' + kind)!.click())
    expect(host.textContent).toContain(title)
    if (kind === 'official') await act(async () => host.querySelector<HTMLInputElement>('input[type=radio]')!.click())
    for (const [key, value] of Object.entries(fields)) {
      const input = host.querySelector<HTMLInputElement>('#' + key)!
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
        input.dispatchEvent(new Event('input', { bubbles: true }))
      })
    }
    await act(async () => host.querySelector<HTMLButtonElement>('button[type=submit]')!.click())
    const modal = document.querySelector('[role=dialog]')
    expect(modal?.textContent).toContain('办理人')
    expect(modal?.textContent).toContain('示例空间')
    expect(vi.mocked(api).mock.calls.some(([path]) => path === base)).toBe(false)
    await act(async () => modal!.querySelector<HTMLButtonElement>('.ant-modal-footer .ant-btn-primary')!.click())
    const expected = kind === 'official' ? { source_appid: 'wxsource', return_origin: location.origin }
      : kind === 'enterprise' ? { ...fields, code_type: 1 } : fields
    expect(vi.mocked(api).mock.calls.find(([path]) => path === base)?.[1]?.body).toEqual({ kind, ...expected })
    expect(replace).toHaveBeenCalledTimes(kind === 'official' ? 1 : 0)
    expect(host.textContent).toContain('微信处理中')
  } finally { act(() => root.unmount()); host.remove() }
})

it.each(['无授权权限', '电脑授权', '微信扫码'])('原单补授权按权限和编号办理（%s）', async action => {
  setup()
  const open = vi.fn(() => ({ location: { replace: vi.fn() }, close: vi.fn() }))
  vi.stubGlobal('open', open)
  const permissions = action === '无授权权限' ? space.permissions : [...space.permissions, 'authorizer.authorize']
  vi.mocked(api).mockImplementation(async request => {
    if (request.startsWith(base + '?')) return { items: [], total: 0 }
    if (request === base + '/' + sample.id) return { ...sample, status: 'partial', appid: 'wxmini', recovery: 'authorize_existing' }
    return { url: 'https://example.com/auth', attempt_id: '123' }
  })
  const host = document.createElement('div')
  const root = createRoot(host)
  try {
    await act(async () => root.render(<MemoryRouter initialEntries={['/tenants/10/mini-program-registration/' + sample.id]}>
      <Routes><Route path="/tenants/:tid/mini-program-registration/:attemptId" element={
        <MiniProgramRegistrationPage workspace={{ ...space, permissions }} actor={actor} accounts={[]} />} /></Routes>
    </MemoryRouter>))
    const authorize = Array.from(host.querySelectorAll('button')).find(b => b.textContent === '补充授权')
    if (action === '无授权权限') {
      expect(authorize).toBeUndefined()
      expect(host.textContent).toContain('请有账号授权权限的成员')
      return
    }
    await act(async () => authorize!.click())
    expect(document.querySelector('[role=dialog]')?.textContent).toContain('wxmini')
    await act(async () => document.querySelector<HTMLButtonElement>(`[aria-label="小程序 · ${action}"]`)!.click())
    if (action === '电脑授权') {
      const [path] = vi.mocked(api).mock.calls.find(([url]) => url.startsWith('/tenants/10/auth-url?'))!
      const params = new URL(path, location.origin).searchParams
      expect(params.get('auth_type')).toBe('2')
      expect(params.get('registration_id')).toBe(sample.id)
    } else {
      const [, options] = vi.mocked(api).mock.calls.find(([url]) => url.endsWith('/authorizers/scan-attempts'))!
      expect(options?.body).toEqual({ auth_type: 2, registration_id: sample.id })
    }
  } finally { act(() => root.unmount()) }
})

it('个人核验码本地下载，刷新只更新原申请并隐藏失效二维码', async () => {
  setup()
  const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  const toDataURL = vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,AA==')
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  let refreshed = false
  vi.mocked(api).mockImplementation(async request => {
    if (request.includes('?')) return { items: [sample], total: 1 }
    if (request.endsWith('/refresh')) refreshed = true
    return { ...sample, kind: 'personal', source_name: 'te***87', authorize_url: 'https://example.com/verify',
      expires_at: new Date(Date.now() + (refreshed ? -1 : 1) * 60000).toISOString() }
  })
  const host = document.createElement('div')
  const root = createRoot(host)
  try {
    await act(async () => root.render(<MemoryRouter initialEntries={['/tenants/10/mini-program-registration/' + sample.id]}>
      <Routes><Route path="/tenants/:tid/mini-program-registration/:attemptId" element={
        <MiniProgramRegistrationPage workspace={space} actor={actor} accounts={[]} />} /></Routes>
    </MemoryRouter>))
    expect(host.querySelectorAll('canvas')).toHaveLength(1)
    expect(host.innerHTML).not.toContain('https://example.com/verify')
    expect(host.textContent).not.toContain('取消本次注册')
    const press = (label: string) => act(async () => Array.from(host.querySelectorAll('button')).find(b => b.textContent?.includes(label))!.click())
    await press('下载核验码')
    expect(toDataURL).toHaveBeenCalledWith('image/png')
    expect(click).toHaveBeenCalledOnce()
    expect(click.mock.contexts[0]).toMatchObject({ download: '个人注册核验码-' + sample.id + '.png' })
    await press('刷新进度')
    expect(host.querySelector('canvas')).toBeNull()
    expect(host.textContent).not.toContain('下载核验码')
    expect(vi.mocked(api).mock.calls.filter(([, options]) => options?.method === 'POST')).toEqual([
      [base + '/' + sample.id + '/refresh', { method: 'POST' }],
    ])
  } finally {
    act(() => root.unmount())
    getContext.mockRestore()
    toDataURL.mockRestore()
    click.mockRestore()
  }
})

it.each([
  ['owner', [], true],
  ['admin', ['access_key.manage'], true],
  ['admin', [], false],
  ['user', ['access_key.manage'], false],
] as const)('访问密钥仅所有者及获授权管理员可见且允许直达（%s %j）', async (role, permissions, allowed) => {
  const { nav, main, requests } = await workspace('access-keys', [...permissions], role)
  expect(nav.includes('访问密钥')).toBe(allowed)
  expect(requests.includes('/tenants/10/access-keys')).toBe(allowed)
  expect(main.includes('没有管理访问密钥的权限')).toBe(!allowed)
})
