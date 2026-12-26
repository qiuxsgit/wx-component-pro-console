// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { api, ApiError } from '../lib/api'
import { AccountTools } from './AccountTools'

vi.mock('../lib/api', async original => ({ ...await original<typeof import('../lib/api')>(), api: vi.fn() }))

const path = '/tenants/42/authorizers/wx-target'
const project = { project_id: '9007199254740999', name: '项目甲', visibility: 2, shared: false }
const draft = {
  draft_id: '9007199254740997', create_time: 1750000000, source_miniprogram: '开发来源',
  source_miniprogram_appid: 'wx-source', user_version: '2.3', user_desc: '优化提示', projects: [project],
}
const template = { template_id: '36', user_version: '1.3', user_desc: '旧版本', create_time: 10 }
const request = vi.mocked(api)
const button = (text: string) => [...document.querySelectorAll('button')].find(b => b.textContent === text)!
const click = async (element: HTMLElement) => act(async () => element.click())
const submit = () => button('入库并提交体验版')
const dialog = () => document.querySelector('[role="dialog"]')!.textContent!
let root: ReturnType<typeof createRoot>
afterEach(async () => {
  await act(() => root.unmount())
  document.body.replaceChildren()
  vi.unstubAllGlobals()
  request.mockReset()
})

async function open({ mode = true, drafts = [draft] as typeof draft[] | null, templates = [] as typeof template[], result = { status: 'committed' } as unknown } = {}) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const computedStyle = window.getComputedStyle
  vi.stubGlobal('getComputedStyle', (element: Element) => computedStyle(element))
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
  request.mockImplementation(async url => {
    if (url === '/tenants/42/templates') return { items: templates, developer_mode: mode }
    if (url === path + '/template-drafts') {
      if (!drafts) throw new ApiError('草稿不可用', 403)
      return { items: drafts }
    }
    if (url === path + '/import-and-commit') {
      if (result instanceof Error) throw result
      return result
    }
    if (url === path + '/slots') return { trial: { id: '7', user_version: '1.2' } }
    return { items: [], total: 0 }
  })
  root = createRoot(document.body.appendChild(document.createElement('div')))
  await act(async () => root.render(<MemoryRouter><AccountTools workspace={{
    tenant_id: '42', role: 'user', name: '工作空间', status: 1, permissions: ['mp.code.commit'],
  }} appid="wx-target" section="versions" autoRelease={{ revision: 0, saving: false, save: vi.fn() }} /></MemoryRouter>))
  await click(button('提交代码'))
}

async function select(index: number, text: string) {
  const control = document.querySelectorAll('.ant-select')[index]
  await act(async () => { control.querySelector('input')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })) })
  const options = [...document.querySelectorAll<HTMLElement>('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option')]
  const selected = options.find(option => option.textContent?.includes(text))
  expect(selected, text).toBeDefined()
  await click(selected!)
  return options.map(option => option.textContent)
}

it('开关关闭时只提供原有模板提交', async () => {
  await open({ mode: false, templates: [template] })
  expect(dialog()).not.toContain('开发草稿')
  expect(request.mock.calls.some(([url]) => url.endsWith('/template-drafts'))).toBe(false)
  await select(0, '#36')
  await click(button('上传为体验版'))
  expect(request).toHaveBeenCalledWith(path + '/commit', { method: 'POST', body: {
    template_id: '36', user_version: '1.3', user_desc: '旧版本', ext_json: '{"extAppid":"wx-target"}',
  } })
})

it.each([{ drafts: [], message: '暂无可用草稿' }, { drafts: null, message: '草稿不可用' }])('草稿缺失时可切回代码模板 $message', async ({ drafts, message }) => {
  await open({ drafts, templates: [template] })
  expect(dialog()).toContain(message)
  expect(submit().disabled).toBe(true)
  await click([...document.querySelectorAll<HTMLElement>('[role="tab"]')].find(el => el.textContent === '代码模板')!)
  await select(0, '#36')
  expect(button('上传为体验版').disabled).toBe(false)
})

it('没有模板时默认开发草稿，自动选中唯一项目并按目标账号提交，成功刷新', async () => {
  await open()
  expect(dialog()).toContain('开发草稿')
  expect(dialog()).toContain('wx-target')
  expect(dialog()).toContain('上传将覆盖当前体验版')
  await select(0, 'wx-source')
  expect(dialog()).toContain('项目甲')
  expect(dialog()).toContain('仅本工作空间')
  const input = document.querySelector<HTMLInputElement>('#version')!
  expect(input.value).toBe('2.3')
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '2.4')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await click(submit())
  expect(request).toHaveBeenCalledWith(path + '/import-and-commit', { method: 'POST', body: {
    draft_id: draft.draft_id, draft_created_at: draft.create_time, project_id: project.project_id,
    user_version: '2.4', user_desc: '优化提示', ext_json: '{"extAppid":"wx-target"}',
  } })
  expect(request.mock.calls.filter(([url]) => url.endsWith('/slots'))).toHaveLength(2)
})

it('草稿倒序展示，换草稿重选项目，通用及共享均提示影响', async () => {
  await open({ drafts: [draft, { ...draft, draft_id: '2', create_time: draft.create_time + 1, user_version: '3.0', projects: [
    { ...project, shared: true }, { ...project, project_id: '2', name: '项目乙', visibility: 1 },
  ] }] })
  expect(await select(0, '2.3')).toMatchObject([expect.stringContaining('3.0'), expect.stringContaining('2.3')])
  await select(0, '3.0')
  expect(submit().disabled).toBe(true)
  for (const name of ['项目甲', '项目乙']) {
    await select(1, name)
    expect(dialog()).toContain('其他获授权的工作空间也能使用该模板，即使体验版提交失败')
    expect(submit().disabled).toBe(false)
  }
})

it('已入库但提交失败时保留表单并只按模板重试', async () => {
  await open({ result: { status: 'commit_failed', template_id: '72', message: '微信拒绝' } })
  await select(0, 'wx-source')
  await click(submit())
  expect(dialog()).toContain('72')
  expect(dialog()).toContain('微信拒绝')
  await click(button('重试提交体验版'))
  expect(request).toHaveBeenCalledWith(path + '/commit', { method: 'POST', body: {
    template_id: '72', user_version: '2.3', user_desc: '优化提示', ext_json: '{"extAppid":"wx-target"}',
  } })
  expect(request.mock.calls.filter(([url]) => url.endsWith('/import-and-commit'))).toHaveLength(1)
})

it.each([
  [{ status: 'pending' }, '管理员'], [{ status: 'unknown' }, '核实'],
  [{ status: 'unrecorded' }, '未记账'], [new TypeError('network'), '核实'],
] as const)('结果需核实时阻止重复提交 %o', async (result, message) => {
  await open({ result })
  await select(0, 'wx-source')
  await click(submit())
  expect(dialog()).toContain(message)
  expect(submit().disabled).toBe(true)
})

it('明确拒绝入库后保留表单允许修正', async () => {
  await open({ result: new ApiError('说明过长', 400) })
  await select(0, 'wx-source')
  await click(submit())
  expect(dialog()).toContain('说明过长')
  expect(submit().disabled).toBe(false)
})

it('服务端返回网关异常时保留原因并要求核实', async () => {
  await open({ result: new ApiError('微信连接中断', 502) })
  await select(0, 'wx-source')
  await click(submit())
  expect(dialog()).toContain('微信连接中断')
  expect(dialog()).toContain('核实')
  expect(submit().disabled).toBe(true)
})

it.each(['pending', 'unknown', 'unrecorded'])('已有 %s 服务端提示时不叠加默认提示', async status => {
  const message = '请管理员核对上传记录。'
  await open({ result: { status, message } })
  await select(0, 'wx-source')
  await click(submit())
  expect(document.querySelector('.ant-alert-error')?.textContent).toBe(message)
  expect(submit().disabled).toBe(true)
})

it('切换来源清除提交错误，保留扩展配置', async () => {
  await open({ result: new ApiError('草稿已失效', 400), templates: [template] })
  await select(0, 'wx-source')
  const config = '{"ext":{"env":"test"}}'
  const extra = () => document.querySelector<HTMLTextAreaElement>('#extra')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(extra(), config)
    extra().dispatchEvent(new Event('input', { bubbles: true }))
  })
  await click(submit())
  expect(dialog()).toContain('草稿已失效')
  for (const tab of ['代码模板', '开发草稿']) {
    await click([...document.querySelectorAll<HTMLElement>('[role="tab"]')].find(el => el.textContent === tab)!)
    expect(dialog()).not.toContain('草稿已失效')
    expect(extra().value).toBe(config)
  }
})
