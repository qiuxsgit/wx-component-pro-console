// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { PolicyEditor } from './PolicyEditor'
import { AccessKeys } from '../AccessKeys'

const actions = [
  { code: 'mp:SendSubscribeMessage', name: '小程序订阅消息', account_types: [2] },
  { code: 'oa:SendTemplateMessage', name: '服务号模板消息', account_types: [1] },
  { code: 'oa:SendSubscribeNotification', name: '服务号订阅通知', account_types: [1] },
]
const system = { code: 'MessageSend', name: '通知代发', version: 1, kind: 'system' as const, remark: '消息',
  document: { Version: '1' as const, Statement: [{ Effect: 'Allow' as const, Action: actions.map(a => a.code) }] } }
const custom = { ...system, kind: 'custom' as const, code: 'Sales', name: '商城', version: 3 }
const catalog = { actions, items: [system, custom] }
let root: ReturnType<typeof createRoot>
const request = vi.fn()
const ok = (data: unknown) => Response.json({ code: 200, data })
beforeEach(() => {
  const computed = window.getComputedStyle
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('getComputedStyle', (element: Element) => computed(element))
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }))
  vi.stubGlobal('fetch', request.mockReset())
  root = createRoot(document.body.appendChild(document.createElement('div')))
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

function button(label: string) {
  const scope = [...document.querySelectorAll('[role=dialog]')].at(-1) ?? document
  return [...scope.querySelectorAll('button')].find(el => el.textContent.replace(/\s/g, '').startsWith(label) || el.ariaLabel === label)!
}
const click = (label: string) => act(async () => button(label).click())
const field = (label: string) => document.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!
const input = (el: HTMLInputElement | HTMLTextAreaElement, value: string) => act(async () => {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
})
const area = () => document.querySelector('textarea')!
const editor = (policy?: typeof custom | typeof system) => act(async () => root.render(
  <PolicyEditor tid="100" catalog={catalog} policy={policy} onClose={() => {}} onSaved={() => {}} />,
))

it('启用后按页签查询策略与关联密钥，系统策略只读，复制清空代码', async () => {
  request.mockImplementation((url: string) => Promise.resolve(ok(url.endsWith('/access-keys') ? { policies_enabled: true, items: [] }
    : url.endsWith('/MessageSend') ? { policy: system, keys: [{ id: '9007199254740993', name: '订单服务', version: 5, appids: ['wxA'] }] } : catalog)))
  await act(async () => root.render(<AccessKeys tid="100" accounts={[]} />))
  await act(async () => document.querySelectorAll<HTMLElement>('[role=tab]')[1].click())
  await click('关联密钥')
  expect(document.querySelector('[role=dialog]')?.textContent).toContain('订单服务')
  await click('关闭')
  await click('查看')
  expect(field('策略名称').readOnly).toBe(true)
  expect(field('小程序订阅消息').disabled).toBe(true)
  await click('脚本')
  expect(area().readOnly).toBe(true)
  await click('复制为自定义策略')
  expect(field('策略代码').value).toBe('')
  expect(field('策略名称').readOnly).toBe(false)
  expect(field('小程序订阅消息').checked).toBe(true)
  await input(field('策略代码'), 'messagesend')
  await click('创建策略')
  await vi.waitFor(() => expect(document.body.textContent).toContain('策略代码已存在'))
  expect(request.mock.calls.every(([, options]) => !options.method)).toBe(true)
  await input(field('策略代码'), 'New')
  await click('创建策略')
  const [url, opts] = request.mock.calls.find(([, opts]) => opts.method === 'POST')!
  expect(url).toBe('/api/v1/tenants/100/access-key-policies')
  expect(opts.headers.get('X-Workspace-Request')).toBe('1')
  expect(JSON.parse(opts.body)).toEqual({ code: 'New', name: '通知代发 副本', remark: '消息', document: system.document })
})

it('过滤后组勾选保留隐藏项，切换语句、切换模式保留互相冲突的权限', async () => {
  await editor()
  await act(async () => field('小程序订阅消息').click())
  expect(field('通知代发').indeterminate).toBe(true)
  await input(field('搜索权限'), '模板')
  await act(async () => field('通知代发').click())
  await click('添加语句')
  await click('拒绝Deny')
  await act(async () => field('服务号模板消息').click())
  await click('语句1')
  expect(field('小程序订阅消息').checked).toBe(true)
  expect(field('服务号订阅通知').checked).toBe(false)
  await click('脚本')
  expect(JSON.parse(area().value).Statement).toEqual([
    { Effect: 'Allow', Action: ['mp:SendSubscribeMessage', 'oa:SendTemplateMessage'] },
    { Effect: 'Deny', Action: ['oa:SendTemplateMessage'] },
  ])
  await input(field('搜索代码参考'), '模板')
  expect(document.querySelector('.key-reference')?.textContent).not.toContain('小程序订阅消息')
  await click('可视化')
  await click('移除小程序订阅消息')
  await click('语句2')
  await click('清空')
  expect(field('服务号模板消息').checked).toBe(false)
  await click('移除当前语句')
  expect(field('服务号模板消息').checked).toBe(true)
  expect(field('小程序订阅消息').checked).toBe(false)
})

it('脚本重复字段保留原文且禁止格式化、切换和保存，修正后可切换', async () => {
  await editor(custom)
  expect(field('策略代码').readOnly).toBe(true)
  await click('脚本')
  const bad = '{"Version":"1",\n"Version":"1","Statement":[]}'
  await input(area(), bad)
  for (const action of ['格式化', '校验', '可视化', '保存']) {
    await click(action)
    expect(area().value).toBe(bad)
    expect(document.body.textContent).toContain('第 2 行')
    expect(area().selectionStart).toBe(bad.indexOf('\n') + 1)
  }
  expect(request).not.toHaveBeenCalled()
  await input(area(), JSON.stringify(system.document))
  await click('格式化')
  expect(area().value).toContain('\n')
  await click('校验')
  expect(document.body.textContent).toContain('校验通过')
  await click('可视化')
  expect(field('服务号模板消息').checked).toBe(true)
})

it('预览列出恢复和拒绝来源，确认携带原版本，冲突不丢失草稿', async () => {
  await editor(custom)
  await input(field('备注'), '新版')
  const impact = { confirmation_required: true, preview_version: 'p1', keys: [{ id: '8', name: '订单服务', version: 2, accounts: [{
    appid: 'wxA', allowed: ['oa:SendTemplateMessage'], added: ['oa:SendTemplateMessage'], restored: ['oa:SendTemplateMessage'],
    removed: [], unavailable: [], denied_by: { 'oa:SendSubscribeNotification': ['Block'] },
  }] }] }
  request.mockResolvedValueOnce(ok(impact)).mockResolvedValueOnce(Response.json({ code: 409, message: '版本发生变化' }))
  await click('保存')
  expect(request).toHaveBeenCalledTimes(1)
  expect(document.body.textContent).toContain('订单服务')
  expect(document.body.textContent).not.toContain('立即按新策略授权')
  expect(document.body.textContent).toContain('恢复')
  expect(document.body.textContent).toContain('Block')
  await click('确认保存')
  const [url, opts] = request.mock.calls[1]
  expect(url).toBe('/api/v1/tenants/100/access-key-policies/Sales')
  expect(opts.method).toBe('PUT')
  expect(opts.headers.get('X-Workspace-Request')).toBe('1')
  const body = { name: '商城', remark: '新版', document: custom.document, version: 3 }
  expect(JSON.parse(request.mock.calls[0][1].body)).toEqual({ ...body, mode: 'policy', policy_code: 'Sales' })
  expect(JSON.parse(opts.body)).toEqual({ ...body, preview_version: 'p1' })
  expect(field('备注').value).toBe('新版')
  expect(document.body.textContent).toContain('重新核对')
})

it('保存时定位空语句，补齐后未关联策略直接携预览版本保存', async () => {
  await editor(custom)
  await click('添加语句')
  await click('语句1')
  await click('保存')
  expect(request).not.toHaveBeenCalled()
  expect(document.body.textContent).toContain('第 2 条语句')
  await vi.waitFor(() => expect(document.activeElement).toBe(field('搜索权限')))
  await click('全部收起')
  expect(field('服务号模板消息')).toBeNull()
  await input(field('搜索权限'), '服务号')
  await act(async () => field('通知代发').click())
  request.mockResolvedValueOnce(ok({ confirmation_required: false, preview_version: 'p2', keys: [] })).mockResolvedValueOnce(ok(custom))
  await click('保存')
  expect(JSON.parse(request.mock.calls[1][1].body)).toMatchObject({ preview_version: 'p2', document: {
    Statement: [system.document.Statement[0], { Effect: 'Allow', Action: ['oa:SendTemplateMessage', 'oa:SendSubscribeNotification'] }],
  } })
})

it('过滤结果无匹配不清空选择，脚本禁止未知权限切换', async () => {
  await editor(custom)
  await input(field('搜索权限'), '不存在')
  expect(document.body.textContent).toContain('没有匹配')
  await click('脚本')
  const raw = area().value
  expect(JSON.parse(raw)).toEqual(custom.document)
  await input(area(), raw.replace('mp:SendSubscribeMessage', '*'))
  await click('可视化')
  expect(area().value).toContain('*')
  await click('保存')
  expect(request).not.toHaveBeenCalled()
  expect(document.activeElement).toBe(area())
})

it.each(['/access-keys', '/access-key-policies'])('刷新时等待两份结果，%s 延迟失败不会丢失新草稿', async path => {
  const success = (url: string) => Promise.resolve(ok(url.endsWith('/access-keys') ? { policies_enabled: true, items: [] } : catalog))
  request.mockImplementation(success)
  await act(async () => root.render(<AccessKeys tid="100" accounts={[]} />))
  await act(async () => document.querySelectorAll<HTMLElement>('[role=tab]')[1].click())
  expect(button('创建策略').disabled).toBe(false)
  let fail!: (response: Response) => void
  const delayed = new Promise<Response>(resolve => { fail = resolve })
  request.mockImplementation((url: string) => url.endsWith(path) ? delayed : success(url))
  await click('刷新')
  for (const action of ['创建策略', '编辑', '复制', '查看']) expect(button(action).disabled).toBe(true)
  await click('创建策略')
  expect(field('策略名称')).toBeNull()
  await act(async () => fail(Response.json({ code: 500, message: '刷新失败' })))
  expect(document.body.textContent).toContain('刷新失败')
  request.mockImplementation(success)
  await click('重试')
  if (path === '/access-keys') await act(async () => document.querySelectorAll<HTMLElement>('[role=tab]')[1].click())
  await click('创建策略')
  expect(field('策略名称').readOnly).toBe(false)
})

it('Esc 关闭策略变更确认，焦点回到保存且保留未提交的编辑内容', async () => {
  // rc-util 在 test 模式为所有弹窗返回同一个 ID，无法区分 Esc 所在层。
  vi.stubEnv('NODE_ENV', 'development')
  await editor(custom)
  await input(field('备注'), '待核对')
  request.mockResolvedValueOnce(ok({ confirmation_required: true, preview_version: 'p1', keys: [] }))
  const save = button('保存')
  await act(async () => { save.focus(); save.click() })
  expect(document.querySelectorAll('[role=dialog]')).toHaveLength(2)
  await act(async () => {
    const confirm = button('确认保存')
    confirm.focus()
    confirm.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  })
  expect(document.querySelectorAll('[role=dialog]')).toHaveLength(1)
  expect(document.activeElement === save).toBe(true)
  expect(field('备注').value).toBe('待核对')
  expect(request).toHaveBeenCalledTimes(1)
})
