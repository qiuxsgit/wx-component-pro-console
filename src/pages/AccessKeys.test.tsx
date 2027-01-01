// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createECDH, webcrypto } from 'node:crypto'
import { BrandProvider } from '../ui'
import { AccessKeys } from './AccessKeys'

let root: ReturnType<typeof createRoot>
beforeEach(() => {
  const computed = window.getComputedStyle
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('getComputedStyle', (element: Element) => computed(element))
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }))
  vi.stubGlobal('fetch', vi.fn())
  root = createRoot(document.body.appendChild(document.createElement('div')))
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

const key = { name: '商城', id: '9007199254740993', access_key: 'ak_sample', appids: ['wx1', 'wx2'], expires_at: null, revoked_at: null, version: 1 }
const ok = (data: unknown) => Response.json({ code: 200, data })

it('兼容期列出可用、过期和吊销的密钥，吊销后不可编辑', async () => {
  vi.stubGlobal('fetch', async () => ok({ items: [
    key, { ...key, id: '2', allow_unionid: true, expires_at: '2020-01-01T00:00:00Z' }, { ...key, id: '3', revoked_at: '2020-02-01T00:00:00Z' },
  ] }))
  await act(async () => root.render(<AccessKeys tid="100" accounts={[]} />))
  const page = document.body.textContent
  for (const label of ['序号', '小程序登录换码', '允许查询 UnionID', 'ak_sample', 'wx1', 'wx2', '永不过期', '已过期', '已吊销', '创建密钥']) expect(page).toContain(label)
  expect(document.querySelectorAll('tbody td:last-child button')).toHaveLength(4)
  expect(page).not.toContain('权限策略')
  expect(page).not.toContain('接口文档')
  expect(page).toContain('请联系平台管理员')
})

it('服务商接口地址独立于官网文档，支持直接复制根地址', async () => {
  const data = { public_url: 'https://www.example.com', console_url: 'https://console.example.com',
    project_mcp_origin: 'https://mcp.example.com', integration_origin: 'https://api.example.com:8443' }
  vi.stubGlobal('fetch', async (path: string) => ok(path.endsWith('/access-keys') ? { items: [] } : data))
  await act(async () => root.render(<BrandProvider><AccessKeys tid="100" accounts={[]} /></BrandProvider>))
  const origin = Array.from(document.querySelectorAll('.ant-typography')).find(el => el.textContent === data.integration_origin)
  expect(origin?.querySelector('.ant-typography-copy')).toBeTruthy()
  const link = document.querySelector<HTMLAnchorElement>('a[target="_blank"]')
  expect(link?.textContent).toContain('接口文档')
  expect(link?.href).toBe('https://www.example.com/docs/api/authorizer-access-token/')
})

const accounts = ['wx1', 'wx2', 'wx3'].map((appid, i) => ({ appid, nick_name: '账号' + i, auth_status: i === 2 ? 0 : 1, account_type: 2, head_img: '' }))
const target = 'mp:MessageTarget'
const policy = (code: string, name: string, kind = 'system', Effect = 'Allow') => ({
  code, name, kind, version: 1, remark: '', document: { Version: '1', Statement: [{ Effect, Action: [target] }] },
})
const catalog = {
  items: [policy('Other', 'MessageTarget 扩展'), policy('MessageTarget', '跳转'), policy('Stop', '禁止跳转', 'custom', 'Deny'), policy('Old', '迁移', 'legacy')],
  actions: [{ code: target, name: '作为消息跳转目标', account_types: [2] }],
}
const bindings = [{ policy_code: 'MessageTarget', appids: ['wx1'] }, { policy_code: 'Stop', appids: ['wx1'] }]
const row = { ...key, bindings, accounts: [] }
const base = '/api/v1/tenants/100/access-keys'
const preview = (restore = false) => ({
  preview_version: restore ? 'restore-version' : 'normal-version', confirmation_required: restore,
  keys: [{ id: key.id, name: key.name, version: 1, accounts: [{
    appid: 'wx1', allowed: restore ? [target] : [], denied_by: restore ? {} : { [target]: ['Stop', 'Other'] },
    unavailable: [], added: restore ? [target] : [], removed: [], restored: restore ? [target] : [],
  }] }],
})
async function open(options: {
  existing?: typeof bindings; expiresAt?: string; impact?: () => Response | Promise<Response>; save?: () => Response; failReload?: boolean
} = {}) {
  const writes: { url: string; method: string; body: unknown }[] = []
  const previews: unknown[] = []
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (url.endsWith('/preview')) {
      previews.push(JSON.parse(String(init.body)))
      return options.impact?.() ?? ok(preview())
    }
    if (init.method) {
      writes.push({ url, method: init.method, body: JSON.parse(String(init.body ?? 'null')) })
      if (url.endsWith('/access-key-policies')) return ok(policy('New', '新增', 'custom'))
      return options.save?.() ?? ok(null)
    }
    if (writes.length && options.failReload) return Response.json({ code: 500, message: '刷新失败' })
    return ok(url === base ? { policies_enabled: true, items: [
      { ...row, expires_at: options.expiresAt ?? null, bindings: options.existing ?? bindings }, { ...row, id: '3', revoked_at: '2020-02-01T00:00:00Z' },
    ] } : catalog)
  })
  await act(async () => root.render(<AccessKeys tid="100" accounts={accounts} />))
  return { writes, previews }
}
const dialog = () => [...document.querySelectorAll('[role=dialog]')].at(-1)
const field = (label: string) => dialog()!.querySelector<HTMLInputElement>('[aria-label="' + label + '"]')!
const click = (label: string) => act(async () => {
  const scope = dialog() ?? document
  const el = [...scope.querySelectorAll<HTMLElement>('button,input,label')].find(e =>
    e.ariaLabel === label || e.textContent.replace(/\s/g, '') === label)
  expect(el, label).toBeDefined()
  el!.click()
})
const input = (el: HTMLInputElement | HTMLTextAreaElement, value: string) => act(async () => {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
})
const area = () => document.querySelector('textarea')!
const waitPreview = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 350)) })

it('编辑与绑定策略都回显全部绑定，取消不写入，吊销后无变更入口', async () => {
  const { writes } = await open()
  expect(document.querySelectorAll('tbody tr[data-row-key="3"] td:last-child button')).toHaveLength(0)
  await click('编辑')
  expect(field('密钥名称').value).toBe('商城')
  await click('脚本')
  expect(JSON.parse(area().value)).toEqual({ bindings })
  await click('取消')
  await click('绑定策略')
  expect(field('密钥名称')).toBeNull()
  expect(field('跳转 MessageTarget').checked).toBe(true)
  expect(field('禁止跳转 Stop').checked).toBe(true)
  expect(field('MessageTarget 扩展 Other').checked).toBe(false)
  expect(field('迁移 Old').disabled).toBe(true)
  await click('脚本')
  expect(JSON.parse(area().value)).toEqual({ bindings })
  const invalid = { bindings: [{ policy_code: 'Old', appids: ['wx1'] }] }
  await input(area(), JSON.stringify(invalid))
  for (const label of ['可视化', '保存']) {
    await click(label)
    expect(dialog()?.textContent).toContain('策略代码不可用')
    expect(JSON.parse(area().value)).toEqual(invalid)
  }
  await click('取消')
  expect(writes).toEqual([])
})

it('代码优先命中，切换策略保留各自账号，过滤不清空选择，失效账号不可新增', async () => {
  await open()
  await click('编辑')
  await input(field('搜索策略'), 'messagetarget')
  expect(dialog()!.querySelector('input[type=checkbox]')?.ariaLabel).toBe('跳转 MessageTarget')
  await click('账号1 wx2')
  await click('选择策略 Stop')
  expect(field('账号1 wx2').checked).toBe(false)
  await input(field('搜索微信账号'), '没有')
  await click('脚本')
  expect(JSON.parse(area().value)).toEqual({ bindings: [{ policy_code: 'MessageTarget', appids: ['wx1', 'wx2'] }, bindings[1]] })
  await input(area(), area().value.replace('wx2', 'wx3'))
  await click('保存')
  expect(dialog()?.textContent).toContain('AppID 不可用')
  expect(document.activeElement).toBe(area())
})

it.each(['编辑', '绑定策略'])('%s移除最后拒绝后核对恢复项，确认使用当次预览版本，冲突保留草稿', async entry => {
  const { writes, previews } = await open({ impact: () => ok(preview(true)), save: () => Response.json({ code: 409, message: '版本冲突' }) })
  await click(entry)
  await click('移除禁止跳转')
  await click('保存')
  const body = { version: 1, name: key.name, expires_at: null, bindings: [bindings[0]] }
  expect(previews.at(-1)).toEqual({ mode: 'replace', key_id: key.id, ...body })
  expect(dialog()?.textContent).toContain('恢复 作为消息跳转目标')
  expect(dialog()?.textContent).not.toContain('获得微信令牌后')
  expect(writes).toEqual([])
  await click('确认保存')
  expect(writes).toEqual([{ url: base + '/' + key.id, method: 'PUT', body: { ...body, preview_version: 'restore-version' } }])
  expect(dialog()?.textContent).toContain('重新核对')
  await click('脚本')
  expect(JSON.parse(area().value)).toEqual({ bindings: [bindings[0]] })
})

it('绑定策略可以新增并调整原账号范围，保留未改的策略和精确过期时间', async () => {
  const expiresAt = '2099-01-02T03:04:05.123456+08:00'
  const { writes, previews } = await open({ expiresAt })
  await click('绑定策略')
  await click('账号1 wx2')
  await click('MessageTarget 扩展 Other')
  await click('账号0 wx1')
  await waitPreview()
  expect(dialog()?.textContent).toContain('来自 Stop、Other')
  await click('生效权限')
  expect(dialog()?.textContent).toContain('拒绝 作为消息跳转目标')
  await click('关闭')
  await click('保存')
  const body = { version: 1, name: key.name, expires_at: expiresAt, bindings: [
    { policy_code: 'MessageTarget', appids: ['wx1', 'wx2'] }, bindings[1], { policy_code: 'Other', appids: ['wx1'] },
  ] }
  expect(previews.at(-1)).toEqual({ mode: 'replace', key_id: key.id, ...body })
  expect(writes).toEqual([{ url: base + '/' + key.id, method: 'PUT', body: { ...body, preview_version: 'normal-version' } }])
})

it('绑定策略可取消已绑定的迁移策略，不能扩大其账号范围或移除最后一条绑定', async () => {
  const { writes } = await open({ existing: [{ policy_code: 'Old', appids: ['wx3'] }, bindings[0]] })
  await click('绑定策略')
  expect(field('迁移 Old').checked).toBe(true)
  expect(field('账号2 wx3').checked).toBe(true)
  expect(field('账号0 wx1')).toBeNull()
  await click('迁移 Old')
  await click('跳转 MessageTarget')
  await click('保存')
  expect(dialog()?.textContent).toContain('请至少选择一条策略')
  expect(writes).toEqual([])
  await click('脚本')
  await input(area(), JSON.stringify({ bindings: [bindings[0]] }))
  await click('保存')
  expect(writes[0].body).toMatchObject({ bindings: [bindings[0]] })
})

it('编辑中独立新建并选中策略，取消编辑只写策略', async () => {
  const { writes } = await open({ failReload: true })
  await click('编辑')
  await input(field('密钥名称'), '草稿')
  await click('创建策略')
  await input(field('策略名称'), '新增')
  await input(field('策略代码'), 'New')
  await click('作为消息跳转目标')
  await click('创建策略')
  expect(field('密钥名称').value).toBe('草稿')
  await click('账号1 wx2')
  await click('脚本')
  expect(JSON.parse(area().value)).toEqual({ bindings: [...bindings, { policy_code: 'New', appids: ['wx2'] }] })
  await click('取消')
  expect(writes.map(w => w.url)).toEqual(['/api/v1/tenants/100/access-key-policies'])
  expect(document.body.textContent).toContain('刷新失败')
})

it('只授予跳转，客户端派生凭据，刷新失败仍可保存一次性密钥', async () => {
  vi.stubGlobal('crypto', webcrypto)
  const server = createECDH('prime256v1')
  const { writes, previews } = await open({ save: () => ok({ access_key: 'ak_new', server_public_key: server.generateKeys('base64') }), failReload: true })
  await click('创建密钥')
  await input(field('密钥名称'), '跳转服务')
  await click('永不过期')
  await click('跳转 MessageTarget')
  await click('账号0 wx1')
  await click('创建密钥')
  await vi.waitFor(() => expect(dialog()?.textContent).toContain('AccessSecret'))
  const body = { name: '跳转服务', expires_at: null, bindings: [bindings[0]] }
  expect(previews.at(-1)).toEqual({ mode: 'create', ...body })
  expect(writes).toEqual([{ url: base, method: 'POST', body: { ...body, preview_version: 'normal-version', client_public_key: expect.any(String) } }])
  expect(dialog()?.textContent).toContain('ak_new')
  await click('我已保存')
  expect(document.body.textContent).toContain('刷新失败')
  expect(document.body.textContent).not.toContain('ak_new')
})

it('迟到预览和非法脚本不展示旧权限，迁移策略不可增绑', async () => {
  let finish!: (res: Response) => void
  const first = new Promise<Response>(resolve => { finish = resolve })
  const { writes } = await open({ existing: [{ policy_code: 'Old', appids: ['wx1'] }], impact: () => first })
  await click('编辑')
  expect(field('账号1 wx2')?.checked).toBeFalsy()
  await waitPreview()
  await click('脚本')
  await input(area(), area().value.replace('wx1', 'wx2'))
  await act(async () => finish(ok(preview())))
  expect(dialog()?.textContent).not.toContain('来自 Stop')
  await click('保存')
  expect(dialog()?.textContent).toContain('AppID 不可用')
  expect(writes).toEqual([])
})

it('指定时间切换到永不过期再切回时保留本地时间，编辑成功只发完整绑定', async () => {
  const { writes } = await open()
  const edit = [...document.querySelectorAll('button')].find(b => b.textContent.replace(/\s/g, '') === '编辑')
  await click('编辑')
  await click('指定过期时间')
  const local = '2099-06-01T12:00:01'
  const expires = field('过期时间')
  expect(expires.type).toBe('text')
  await act(async () => expires.focus())
  await input(expires, local.replace('T', ' '))
  await act(async () => { expires.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })) })
  await click('永不过期')
  await click('指定过期时间')
  expect(new Date(field('过期时间').value).toISOString()).toBe(new Date(local).toISOString())
  await click('保存')
  expect(writes).toEqual([{ url: base + '/' + key.id, method: 'PUT', body: {
    name: '商城', version: 1, bindings, expires_at: new Date(local).toISOString(), preview_version: 'normal-version',
  } }])
  expect(document.activeElement === edit).toBe(true)
})

it('绑定策略预览失败可单独重试，预览包含原有账号', async () => {
  let failed = true
  const { writes } = await open({ impact: () => failed ? Response.json({ code: 500, message: '预览失败' }) : ok(preview()) })
  await click('绑定策略')
  await click('MessageTarget 扩展 Other')
  await click('账号1 wx2')
  await waitPreview()
  expect(dialog()?.textContent).toContain('预览失败')
  failed = false
  await click('重试预览')
  await waitPreview()
  expect(dialog()?.textContent).toContain('来自 Stop')
  await click('生效权限')
  expect(dialog()?.textContent).toContain('来自 Stop、Other')
  expect(writes).toEqual([])
})

it('冲突后立即重试必须取得新预览，禁止重用旧版', async () => {
  let count = 0
  const { writes } = await open({
    impact: () => ok({ ...preview(true), preview_version: 'v' + ++count }),
    save: () => Response.json({ code: 409, message: '版本冲突' }),
  })
  await click('编辑')
  await waitPreview()
  await click('保存')
  await click('确认保存')
  await click('保存')
  await click('确认保存')
  expect(writes.map(w => w.body)).toEqual([
    expect.objectContaining({ preview_version: 'v1' }), expect.objectContaining({ preview_version: 'v2' }),
  ])
})

it('吊销前明确风险，取消不提交，确认调用原吊销接口', async () => {
  const { writes } = await open()
  await click('吊销')
  expect(dialog()?.textContent).toContain('失去全部权限')
  await click('取消')
  expect(writes).toEqual([])
  await click('吊销')
  await click('吊销密钥')
  expect(writes).toEqual([{ url: base + '/' + key.id + '/revoke', method: 'POST', body: null }])
})

it('新增取令牌权限需明确风险，取消确认不写入', async () => {
  const impact = preview(true)
  Object.assign(impact.keys[0].accounts[0], {
    allowed: [], added: ['wechat:GetAccessToken'], unavailable: ['wechat:GetAccessToken'], restored: [],
  })
  const { writes } = await open({ impact: () => ok(impact) })
  await click('编辑')
  await click('保存')
  expect(dialog()?.textContent).toContain('获得微信令牌后')
  expect(dialog()?.textContent).not.toContain('立即生效')
  expect(dialog()?.textContent).toContain('新增 wechat:GetAccessToken')
  expect(dialog()?.textContent).toContain('暂不可用 wechat:GetAccessToken')
  await click('取消')
  await click('取消')
  expect(writes).toEqual([])
})

it.each(['生效权限', '保存', '创建策略'])('Esc 逐层关闭%s与绑定编辑器，焦点依次回到各层触发按钮', async label => {
  // rc-util 在 test 模式为所有弹窗返回同一个 ID，无法区分 Esc 所在层。
  vi.stubEnv('NODE_ENV', 'development')
  const { writes } = await open({ impact: () => ok(preview(true)) })
  const button = (text: string) => [...(dialog() ?? document).querySelectorAll('button')].find(b => b.textContent.replace(/\s/g, '') === text)!
  const escape = () => act(async () => {
    const inside = dialog()!.querySelector('button')!
    inside.focus()
    inside.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  })
  const edit = button('编辑')
  await act(async () => { edit.focus(); edit.click() })
  await waitPreview()
  const trigger = button(label)
  await act(async () => { trigger.focus(); trigger.click() })
  expect(document.querySelectorAll('[role=dialog]')).toHaveLength(2)
  await escape()
  expect(document.querySelectorAll('[role=dialog]')).toHaveLength(1)
  expect(document.activeElement === trigger).toBe(true)
  await escape()
  expect(dialog()).toBeUndefined()
  expect(document.activeElement === edit).toBe(true)
  expect(writes).toEqual([])
})
