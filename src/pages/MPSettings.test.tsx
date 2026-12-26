// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { AccountDetail } from './Accounts'

const path = '/tenants/100/authorizers/wx-mini/privacy'
const owner = {
  contact_email: 'dev@example.com', contact_weixin: '', contact_qq: '', contact_phone: '',
  notice_method: '公告', store_expire_timestamp: '', ext_file_media_id: 'old-file',
}
const data = {
  code_exist: 1, update_time: 123, owner_setting: owner, privacy_list: ['Album'],
  privacy_desc: [{ privacy_key: 'Album', privacy_desc: '相册' }],
  setting_list: [{ privacy_key: '自定义', privacy_label: '', privacy_text: '保存作品' }],
}
const ok = (value: unknown) => Response.json({ code: 200, data: value })
const request = vi.fn(async (url: string, options: RequestInit) => {
  if (options.method === 'POST') return ok({ ...data, owner_setting: { ...owner, notice_method: '回读结果' } })
  return ok(url.endsWith('=1') ? { ...data, owner_setting: { ...owner, contact_email: 'online@example.com' } } : data)
})
const posts = () => request.mock.calls.filter(([, options]) => options.method === 'POST')
const body = () => JSON.parse(String(posts().at(-1)![1].body))
let root: Root
beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  const computedStyle = window.getComputedStyle
  vi.stubGlobal('getComputedStyle', (element: Element) => computedStyle(element))
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduced-motion'), addEventListener: vi.fn(), removeEventListener: vi.fn() }))
  vi.stubGlobal('fetch', request.mockClear())
  root = createRoot(document.body.appendChild(document.createElement('div')))
})
afterEach(async () => {
  await act(async () => root.unmount())
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})

async function click(label: string) {
  const scope = document.querySelector('[role=dialog]') ?? document
  const el = [...scope.querySelectorAll<HTMLElement>('button,[role=tab],label')].find(b => b.getAttribute('aria-label') === label || b.textContent.replaceAll(' ', '') === label)
  expect(el, label).toBeDefined()
  await act(async () => el!.click())
}

async function openPage(role: 'user' | 'owner' = 'user', permissions = ['mp.privacy.manage']) {
  const row = { appid: 'wx-mini', nick_name: '小店', account_type: 2, auth_status: 1, head_img: '' }
  await act(async () => root.render(<MemoryRouter initialEntries={[path]}><Routes>
    <Route path="/tenants/:tid/authorizers/:appid/:detail" element={<AccountDetail
      workspace={{ tenant_id: '100', role, status: 1, name: '示例', permissions }}
      profileRequest={[{ status: 'success', data: row }, vi.fn()]} onReauthorize={vi.fn()} onRemoved={vi.fn()} />} />
  </Routes></MemoryRouter>))
  expect(document.body.textContent).toContain('online@example.com')
  expect(document.body.textContent).not.toContain('编辑开发版指引')
  await click('开发版')
}

async function type(label: string, value: string) {
  const input = document.querySelector<HTMLInputElement>('input[aria-label="' + label + '"]')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

async function file(name: string, size: number) {
  const input = document.querySelector<HTMLInputElement>('input[type=file]')!
  Object.defineProperty(input, 'files', { value: [new File(['x'.repeat(size)], name)], configurable: true })
  await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })) })
}

it('基本信息权限不能修改隐私指引', async () => {
  await openPage('user', ['mp.profile.manage'])
  expect(document.body.textContent).toContain('dev@example.com')
  expect(document.body.textContent).not.toContain('编辑开发版指引')
})

it('所有者可取消或保存，默认保留条目和补充文件，回读仅更新开发版', async () => {
  await openPage('owner', [])
  await click('编辑开发版指引')
  expect(document.querySelector('[role=dialog]')?.textContent).toContain('wx-mini')
  await type('通知方式', '短信')
  await click('取消')
  expect(posts()).toHaveLength(0)
  await click('编辑开发版指引')
  await type('保存期限', ' 30天 ')
  await click('保存隐私指引')
  expect(body()).toEqual({ owner_setting: { ...owner, store_expire_timestamp: '30天' }, setting_list: null })
  expect(document.body.textContent).toContain('回读结果')
  await click('现网版')
  expect(document.body.textContent).not.toContain('回读结果')
})

it('校验联系方式、期限和检测项用途，移除自定义项后仅提交保留的条目', async () => {
  await openPage()
  await click('编辑开发版指引')
  await type('联系邮箱', '')
  await type('保存期限', '0天')
  await click('保存隐私指引')
  expect(document.activeElement?.getAttribute('aria-label')).toBe('联系邮箱')
  for (const label of ['联系邮箱', '保存期限']) {
    expect(document.querySelector(`input[aria-label="${label}"]`)?.getAttribute('aria-invalid')).toBe('true')
  }
  await type('联系电话', '12345678')
  await type('保存期限', '')
  await click('编辑隐私条目')
  await click('移除第 1 项')
  await click('保存隐私指引')
  expect(posts()).toHaveLength(0)
  expect(document.activeElement?.getAttribute('aria-label')).toBe('第 1 项用途说明')
  await type('第 1 项用途说明', ' 保存到相册 ')
  await click('保存隐私指引')
  expect(body().setting_list).toEqual([{ privacy_key: 'Album', privacy_text: '保存到相册' }])
})

it('补充文件在保存时上传，上传失败不写入，保存失败保留草稿和已上传标识', async () => {
  await openPage()
  await click('编辑开发版指引')
  for (const [name, size] of [['a.txt', 0], ['a.txt', 102401], ['a.pdf', 1]] as const) {
    await file(name, size)
    expect(document.body.textContent).toContain('请选择非空')
  }
  await file('a.TXT', 102400)
  expect(posts()).toHaveLength(0)
  request.mockResolvedValueOnce(Response.json({ code: 400, message: '上传被拒绝' }))
  await click('保存隐私指引')
  expect(posts()).toHaveLength(1)
  expect(document.body.textContent).toContain('上传被拒绝')
  request.mockResolvedValueOnce(ok({ ext_file_media_id: 'new-file' }))
    .mockResolvedValueOnce(Response.json({ code: 400, message: '用途不符' }))
  await click('保存隐私指引')
  expect(document.body.textContent).toContain('用途不符')
  await click('保存隐私指引')
  expect(posts().map(([url]) => url)).toEqual(['/api/v1' + path + '/file', '/api/v1' + path + '/file', '/api/v1' + path, '/api/v1' + path])
  expect(body().owner_setting.ext_file_media_id).toBe('new-file')
})

it('撤销替换后可明确移除文件，微信回读失败只重新查询', async () => {
  await openPage()
  await click('编辑开发版指引')
  await file('a.txt', 1)
  await click('撤销选择')
  await click('移除补充文件')
  request.mockResolvedValueOnce(ok({ readback_failed: true }))
  await click('保存隐私指引')
  expect(body().owner_setting.ext_file_media_id).toBe('')
  await click('重新查询')
  expect(posts()).toHaveLength(1)
  expect(request.mock.calls.at(-1)![0]).toBe('/api/v1' + path + '?privacy_ver=2')
})

it('未检测到必填类型时可清空，回读为空时提示重新查询', async () => {
  request.mockResolvedValueOnce(ok({ ...data, owner_setting: { ...owner, contact_email: 'online@example.com' } }))
    .mockResolvedValueOnce(ok({ ...data, privacy_list: [] }))
  await openPage()
  await click('编辑开发版指引')
  await click('编辑隐私条目')
  await click('移除第 1 项')
  request.mockResolvedValueOnce(ok({ ...data, update_time: 0, setting_list: [], owner_setting: {} }))
  await click('保存隐私指引')
  expect(body().setting_list).toEqual([])
  expect(document.body.textContent).toContain('微信暂未返回本次提交的开发版指引')
  await click('重新查询')
  expect(document.body.textContent).toContain('编辑开发版指引')
})

it('检测项不能移除，重复的自定义名称不能提交，关闭条目编辑后仍保留原有条目', async () => {
  await openPage()
  await click('编辑开发版指引')
  await click('编辑隐私条目')
  expect(document.querySelector<HTMLButtonElement>('[aria-label="移除第 2 项"]')?.disabled).toBe(true)
  await type('第 1 项自定义名称', ' Album ')
  await type('第 2 项用途说明', '上传照片')
  await click('保存隐私指引')
  expect(posts()).toHaveLength(0)
  expect(document.activeElement?.getAttribute('aria-label')).toBe('第 1 项自定义名称')
  await click('编辑隐私条目')
  await click('保存隐私指引')
  expect(body().setting_list).toBeNull()
})

it('保存后快速切换版本，新的开发版查询返回前不能编辑旧指引', async () => {
  await openPage()
  await click('编辑开发版指引')
  await click('保存隐私指引')
  expect(document.body.textContent).toContain('回读结果')
  request.mockImplementationOnce(() => new Promise(() => {}))
    .mockImplementationOnce(() => new Promise(() => {}))
  await click('现网版')
  await click('开发版')
  expect(document.body.textContent).not.toContain('编辑开发版指引')
  expect(document.body.textContent).not.toContain('dev@example.com')
})
