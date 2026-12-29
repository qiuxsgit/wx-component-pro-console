// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { AccountDetail } from './Accounts'

const path = '/tenants/100/authorizers/wx-mini/basic-info'
const info = { wx_verify_info: { annual_review: true }, nickname_info: { modify_used_count: 1, modify_quota: 2 }, nickname: '小店', principal_name: '示例公司', principal_type: 1, signature_info: { signature: '原来的小程序简介', modify_used_count: 1 } }
const request = vi.fn(async (url: string, options: RequestInit) => {
  if (options.method === 'POST') return Response.json({ code: 400, message: '简介含敏感词' })
  return Response.json({ code: 200, data: url.endsWith('/search') ? { searchable: true } : info })
})
let root: Root

beforeEach(() => {
  Object.defineProperties(URL, {
    createObjectURL: { configurable: true, value: () => 'blob:test' },
    revokeObjectURL: { configurable: true, value: vi.fn() },
  })
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  const computedStyle = window.getComputedStyle
  vi.stubGlobal('getComputedStyle', (element: Element) => computedStyle(element))
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
  vi.stubGlobal('fetch', request.mockClear())
  root = createRoot(document.body.appendChild(document.createElement('div')))
})
afterEach(async () => {
  await act(async () => root.unmount())
  document.body.replaceChildren()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function openPage(manage = true, auth = 1) {
  const row = { appid: 'wx-mini', nick_name: '小店', account_type: 2, auth_status: auth, head_img: '' }
  const permissions = manage ? ['mp.profile.manage'] : []
  await act(async () => root.render(<MemoryRouter initialEntries={[path]}><Routes>
    <Route path="/tenants/:tid/authorizers/:appid/:detail" element={<AccountDetail
      workspace={{ tenant_id: '100', role: 'user', status: 1, name: '示例', permissions }}
      profileRequest={[{ status: 'success', data: row }, vi.fn()]} onReauthorize={vi.fn()} onRemoved={vi.fn()} />} />
  </Routes></MemoryRouter>))
}

async function click(label: string) {
  const scope = document.querySelector('[role=dialog]') ?? document
  const button = [...scope.querySelectorAll('button')].find(b => b.textContent.replaceAll(' ', '') === label)
  expect(button, label).toBeDefined()
  await act(async () => button!.click())
}

it('未授予管理权限时只读资料，缺少额度时不推算', async () => {
  await openPage(false)
  expect(document.body.textContent).toContain('原来的小程序简介')
  expect(document.body.textContent).toContain('示例公司')
  expect(document.body.textContent).toContain('需年审')
  expect(document.body.textContent).toContain('今年剩余 1 次')
  expect(document.body.textContent).not.toMatch(/本月剩余|修改简介|关闭微信搜索|修改名称|设置头像/)
})

it('授权失效不查询基本信息', async () => {
  await openPage(true, 0)
  expect(document.body.textContent).toContain('重新授权')
  expect(request).not.toHaveBeenCalled()
})

it('关闭微信搜索前确认账号，取消不写入', async () => {
  await openPage()
  await click('关闭微信搜索')
  expect(document.querySelector('[role=dialog]')?.textContent).toContain('wx-mini')
  await click('取消')
  expect(request.mock.calls.filter(([, options]) => options.method === 'POST')).toHaveLength(0)
})

it('简介提交附工作台请求头，失败保留输入和错误', async () => {
  await openPage()
  await click('修改简介')
  expect(document.querySelector<HTMLButtonElement>('.ant-modal-footer .ant-btn-primary')?.disabled).toBe(true)
  const input = document.querySelector('textarea')!
  const signature = '给附近居民提供日常购物服务'
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, signature)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await click('保存简介')
  const [url, options] = request.mock.calls.at(-1)!
  expect(url).toBe('/api/v1' + path + '/signature')
  expect(new Headers(options.headers).get('X-Workspace-Request')).toBe('1')
  expect(options.body).toBe(JSON.stringify({ signature }))
  expect(document.body.textContent).toContain('简介含敏感词')
  expect(document.querySelector('textarea')?.value).toBe(signature)
})

it('在允许名称检测时仅提交检测，不写入新名称', async () => {
  request.mockResolvedValueOnce(Response.json({ code: 200, data: { ...info, can_check_name: true } }))
  await openPage()
  await click('修改名称')
  await typeName()
  request.mockResolvedValueOnce(Response.json({ code: 200, data: { hit_condition: true, wording: '请补充材料' } }))
  await click('检测名称')
  const [url, options] = request.mock.calls.at(-1)!
  expect(url).toBe('/api/v1' + path + '/check-name')
  expect(options.body).toBe(JSON.stringify({ nick_name: '新小店' }))
  expect(document.body.textContent).toContain('请补充材料')
})

async function typeName() {
  const input = document.querySelector('[role=dialog] input')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '新小店')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

it('资料读取失败时仍可修改搜索，保存后只重读搜索', async () => {
  request.mockResolvedValueOnce(Response.json({ code: 400, message: '无法获取资料' }))
  await openPage()
  expect(document.body.textContent).toContain('无法获取资料')
  await click('关闭微信搜索')
  request.mockResolvedValueOnce(Response.json({ code: 200, data: null }))
    .mockResolvedValueOnce(Response.json({ code: 200, data: { searchable: false } }))
  await click('确认关闭')
  expect(request.mock.calls.at(-2)?.[1].body).toBe(JSON.stringify({ searchable: false }))
  expect(request.mock.calls.at(-1)?.[0]).toBe('/api/v1' + path + '/search')
  expect(document.body.textContent).toContain('开启微信搜索')
  expect(document.body.textContent).toContain('无法获取资料')
  await click('重试')
  expect(document.body.textContent).toContain('示例公司')
})

async function choose(name: string, index = 0, type = 'image/png') {
  const input = document.querySelectorAll('[role=dialog] input[type=file]')[index]
  Object.defineProperty(input, 'files', { configurable: true, value: [new File(['image'], name, { type })] })
  await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })) })
}

it.each([[1, 'license'], [0, 'id_card']] as const)('主体 %s 可跳过检测，核对后才上传材料', async (principal_type, field) => {
  request.mockResolvedValueOnce(Response.json({ code: 200, data: { ...info, principal_type, can_check_name: false } }))
  await openPage()
  await click('修改名称')
  expect(document.body.textContent).toContain('权限集 31')
  expect(document.body.textContent).toContain(principal_type === 0 ? '选择身份证照片' : '选择营业执照')
  expect(document.body.textContent).toContain('选择补充材料 1')
  expect(document.body.textContent).toContain('API 注册')
  await typeName()
  await choose('证明.png')
  await choose('更换.png')
  await choose('补充.png', 1)
  await click('下一步')
  expect(document.body.textContent).toContain('新小店')
  await click('返回修改')
  expect(document.querySelector<HTMLInputElement>('[role=dialog] input')?.value).toBe('新小店')
  expect(document.body.textContent).toContain('更换.png')
  await click('下一步')
  expect(request.mock.calls).toHaveLength(2)
  request.mockResolvedValueOnce(Response.json({ code: 200, data: { pending: true } }))
    .mockResolvedValueOnce(Response.json({ code: 200, data: { ...info, audit: { nickname: '新小店', audit_stat: 1 } } }))
  await click('确认提交')
  const [url, options] = request.mock.calls.at(-2)!
  expect(url).toBe('/api/v1' + path + '/name')
  const form = options.body as FormData
  expect(form.get('nick_name')).toBe('新小店')
  expect((form.get(field) as File).name).toBe('更换.png')
  expect((form.get('extra') as File).name).toBe('补充.png')
  expect(document.body.textContent).toContain('审核中')
  expect(document.querySelectorAll('.settings-row')[1].textContent).toContain('名称小店新小店')
  expect([...document.querySelectorAll('button')].find(b => b.textContent === '修改名称')?.disabled).toBe(true)
})

it.each([false, true])('头像仅在保存时上传本地裁剪的正方形图片，公众号 %s', async official => {
  const drawImage = vi.fn()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D)
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(fn => fn(new Blob(['crop'], { type: 'image/png' })))
  vi.stubGlobal('Image', class {
    naturalWidth = 1024
    naturalHeight = 512
    onload?: () => void
    set src(_url: string) { this.onload?.() }
  })
  if (official) await openOfficial()
  else await openPage()
  await click('设置头像')
  await choose('原图.png')
  expect(drawImage).toHaveBeenCalledWith(expect.anything(), 256, 0, 512, 512, 0, 0, 512, 512)
  expect(request.mock.calls).toHaveLength(2)
  request.mockResolvedValueOnce(Response.json({ code: 200, data: null }))
  await click('保存头像')
  const [url, options] = request.mock.calls.at(-2)!
  expect(url).toBe((official ? oaBase : '/api/v1' + path) + '/avatar')
  expect(((options.body as FormData).get('file') as File).name).toBe('avatar.png')
})

it.each([
  [{ principal_type: 9 }, '无法确定主体类型'],
  [{ audit_error: '微信查询失败' }, '微信查询失败'],
  [{ nickname_info: { modify_quota: 2, modify_used_count: 2 } }, '今年剩余 0 次'],
] as const)('改名受限时说明原因并禁用操作 %o', async (patch, message) => {
  request.mockResolvedValueOnce(Response.json({ code: 200, data: { ...info, ...patch } }))
  await openPage()
  expect(document.body.textContent).toContain(message)
  expect([...document.querySelectorAll('button')].find(b => b.textContent === '修改名称')?.disabled).toBe(true)
})

it('拒绝非图片材料，提供最多五份补充材料入口', async () => {
  await openPage()
  await click('修改名称')
  await typeName()
  await choose('证明.txt', 0, 'text/plain')
  expect(document.body.textContent).toContain('请选择 JPG')
  expect(document.querySelector<HTMLButtonElement>('.ant-modal-footer .ant-btn-primary')?.disabled).toBe(true)
  await choose('证明.png')
  for (let i = 1; i <= 5; i++) await choose(`补充${i}.png`, i)
  expect(document.querySelectorAll('[role=dialog] input[type=file]')).toHaveLength(6)
  await click('下一步')
  expect(document.body.textContent).toContain('补充材料 5 张')
  expect(request.mock.calls).toHaveLength(2)
})

it('保存后等待微信资料读回，再通知账号导航一次', async () => {
  const posted = vi.fn()
  vi.stubGlobal('BroadcastChannel', class { postMessage = posted; close() {} })
  await openPage()
  await click('修改简介')
  const input = document.querySelector('textarea')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, '给周边居民提供生活服务')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  let reply!: (response: Response) => void
  request.mockResolvedValueOnce(Response.json({ code: 200, data: null }))
    .mockImplementationOnce(() => new Promise(resolve => { reply = resolve }))
  await click('保存简介')
  expect(posted).not.toHaveBeenCalled()
  await act(async () => reply(Response.json({ code: 200, data: info })))
  expect(posted).toHaveBeenCalledTimes(1)
  expect(posted).toHaveBeenCalledWith(expect.objectContaining({ appid: 'wx-mini' }))
})

const oaBase = '/api/v1/tenants/100/authorizers/wx-oa/oa/basic-info'
async function openOfficial(service = 0, permissions = ['oa.profile.manage'], auth = 1) {
  const row = { appid: 'wx-oa', account_type: 1, service_type: service, auth_status: auth, nick_name: '小店',
    head_img: '', alias: 'ourshop', user_name: 'gh_example', verify_type: 0 }
  await act(async () => root.render(<MemoryRouter initialEntries={['/tenants/100/authorizers/wx-oa/basic-info']}>
    <Link to="/tenants/100/authorizers/other/basic-info">切换账号</Link>
    <Routes><Route path="/tenants/:tid/authorizers/:appid/:detail" element={<AccountDetail
      workspace={{ tenant_id: '100', role: 'user', status: 1, name: '示例', permissions }}
      profileRequest={[{ status: 'success', data: row }, vi.fn()]} onReauthorize={vi.fn()} onRemoved={vi.fn()} />} /></Routes>
  </MemoryRouter>))
}

it('只有小程序权限时订阅号资料只读，不查询搜索或改名', async () => {
  await openOfficial(0, ['mp.profile.manage'])
  expect(request.mock.calls.map(([url]) => url)).toContain(oaBase)
  expect(request.mock.calls.some(([url]) => url.endsWith('/search'))).toBe(false)
  for (const text of ['ourshop', 'gh_example', '示例公司', '微信认证']) expect(document.body.textContent).toContain(text)
  expect(document.body.textContent).not.toMatch(/修改名称|修改简介|设置头像|微信搜索|改名|今年剩余/)
})

it('服务号额度耗尽禁用头像，简介额度缺失仍可编辑，取消不写入', async () => {
  request.mockImplementation(async url => Response.json({ code: 200, data: url.endsWith('/oa-entry') ? { enabled: true } :
    { ...info, head_image_info: { head_image_url: 'photo', modify_quota: 1, modify_used_count: 1 } } }))
  try {
    await openOfficial(2)
    expect([...document.querySelectorAll('button')].find(b => b.textContent === '修改头像')?.disabled).toBe(true)
    expect(document.body.textContent).not.toMatch(/本月剩余|修改名称|小程序资料/)
    await click('修改简介')
    expect(document.querySelector('[role=dialog]')?.textContent).toContain('wx-oa')
    expect(document.querySelector<HTMLButtonElement>('.ant-modal-footer .ant-btn-primary')?.disabled).toBe(true)
    await click('取消')
    expect(request.mock.calls.some(([, init]) => init.method === 'POST')).toBe(false)
  } finally { request.mockReset() }
})

it('公众号简介失败保留编辑，重试成功后回读失败只允许刷新', async () => {
  await openOfficial()
  await click('修改简介')
  const input = document.querySelector('textarea')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, ' 日常购物服务 ')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await click('保存简介')
  expect(document.body.textContent).toContain('简介含敏感词')
  expect(input.value).toBe(' 日常购物服务 ')
  const [url, init] = request.mock.calls.at(-1)!
  expect(url).toBe(oaBase + '/signature')
  expect(new Headers(init.headers).get('X-Workspace-Request')).toBe('1')
  expect(init.body).toBe(JSON.stringify({ signature: '日常购物服务' }))
  request.mockClear().mockResolvedValueOnce(Response.json({ code: 200 }))
    .mockResolvedValueOnce(Response.json({ code: 400, message: '读取失败' }))
  const save = document.querySelector<HTMLButtonElement>('.ant-modal-footer .ant-btn-primary')!
  await act(async () => { save.click(); save.click() })
  expect(document.body.textContent).toContain('简介已提交')
  expect(document.body.textContent).toContain('读取失败')
  await click('刷新')
  expect(request.mock.calls.map(([path]) => path)).toEqual([oaBase + '/signature', oaBase, oaBase])
})

it('公众号授权失效不请求资料，提示重新授权', async () => {
  await openOfficial(0, ['authorizer.authorize'], 0)
  expect(document.body.textContent).toContain('重新授权')
  expect(document.body.textContent).not.toContain('小程序')
  expect(request).not.toHaveBeenCalled()
})

it('切换账号后不沿用原账号的编辑弹窗', async () => {
  await openOfficial()
  await click('修改简介')
  await act(async () => document.querySelector<HTMLAnchorElement>('a[href*="/other/"]')!.click())
  expect(document.querySelector('[role=dialog]')).toBeNull()
  expect(request.mock.calls.some(([url]) => url.endsWith('/other/oa/basic-info'))).toBe(true)
})
