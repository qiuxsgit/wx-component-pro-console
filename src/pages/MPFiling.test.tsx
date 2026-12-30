// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { beforeEach, afterEach, it, expect, vi } from 'vitest'
import { AccountDetail } from './Accounts'
import { clearSubject, emptyForm, editPerson, type Draft, type Overview } from '../lib/mpFiling'

const options: Record<string, unknown[]> = {
  identities: [{ name: '职业', node_list: [{ name: '测试职业', leaf_info: { requirement: '请提供测试执业证书' } }] }],
  approvals: [{ type: 1, name: '示例行业' }, { type: 2, name: '以上都不涉及' }],
  subjects: [{ type: 4, name: '企业' }, { type: 17, name: '个体工商户' }],
  certificates: [{ type: 8, name: '测试证照', subject_type: 17 }],
  districts: [{ code: 10, name: '测试省', sub_list: [{ code: 11, name: '测试市', sub_list: [{ code: 12, name: '测试区' }] }] }],
}
const path = '/tenants/7/authorizers/wxmini/filing'
let router: ReturnType<typeof createMemoryRouter>
let root: Root, container: HTMLElement, overview: Overview, draft: Draft
const ok = (data: unknown) => Response.json({ code: 200, data })
const request = vi.fn(async (url: string, init: RequestInit) => {
  if (url.endsWith('/filing')) return ok(overview)
  if (url.includes('/options?')) return ok(options[url.split('=')[1]] ?? [])
  if (url.endsWith('/draft')) {
    const body = JSON.parse(String(init.body))
    draft = { ...draft, form: body.form, step: body.step, revision: draft.revision + 1 }
    const principal = draft.form.icp_subject.principal_info
    if (principal.mobile) principal.mobile = '****' + principal.mobile.slice(-4)
    for (const slot of body.remove ?? []) delete draft.refs[slot]
    return ok(draft)
  }
  if (url.endsWith('/upload-token')) return ok({ provider: 'oss', fields: { key: 'private' }, url: 'https://storage.test', ticket: 'ticket' })
  if (url === 'https://storage.test') return new Response('')
  if (url.endsWith('/upload-confirm')) return ok({ bound: true, revision: 9, category: 'file', purpose: 'license' })
  if (url.endsWith('/actions')) return ok({ ...overview.current, state: 'paying', actions: [] })
  throw new Error(url)
})
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  const style = window.getComputedStyle
  vi.stubGlobal('getComputedStyle', (el: Element) => style(el))
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
  vi.stubGlobal('fetch', request.mockClear())
  root = createRoot(container = document.body.appendChild(document.createElement('div')))
  const wechat = { subject: '示例公司', nickname: '小店', principal_type: 1, checked_at: '2026-12-23T02:00:00Z' }
  draft = { id: '9007199254740993', kind: 'auth', state: 'draft', step: 1, revision: 7, refs: { license: 'bound' },
    updated_by: '张三', updated_at: wechat.checked_at, form: emptyForm('auth', wechat) }
  overview = { ownership: '1798250000123456', manage: true, view: false, delete: false, wechat, blocked: {}, history: [], actions: [],
    current: { ...draft, draft, actions: ['submit', 'delete'], paid: false, auth_passed: false } }
})
afterEach(async () => {
  await act(async () => root.unmount())
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})
async function open(auth = 1) {
  const row = { appid: 'wxmini', nick_name: '小店', account_type: 2, auth_status: auth, head_img: '' }
  router = createMemoryRouter([{ path: '/tenants/:tid/authorizers/:appid/:detail', element: <AccountDetail
      workspace={{ tenant_id: '7', role: 'user', status: 1, name: '示例', permissions: ['authorizer.authorize'] }}
      profileRequest={[{ status: 'success', data: row }, vi.fn()]} onReauthorize={vi.fn()} onRemoved={vi.fn()} /> },
    { path: '/other', element: <p>另一个账号</p> }], { initialEntries: [path] })
  await act(async () => root.render(<RouterProvider router={router} />))
}
async function click(label: string) {
  const b = [...document.querySelectorAll('button')].find(b => b.textContent.replaceAll(' ', '') === label || b.getAttribute('aria-label') === label)
  expect(b, label).toBeDefined()
  await act(async () => b!.click())
}
async function type(el: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
function materialText(label: string, index = 0) {
  return container.querySelectorAll(`input[type=file][aria-label="${label}"]`)[index]?.closest('.filing-slot')?.textContent
}
it('材料指引：个人年审无补充资质时可跳过上传', async () => {
  overview.wechat.principal_type = 0
  overview.current!.kind = draft.kind = 'annual'
  draft.refs = {}
  draft.form = emptyForm('annual', overview.wechat)
  await open()
  await click('继续填写')
  expect(materialText('其他资质证明')).toContain('选填')
  expect(materialText('其他资质证明')).toContain('可直接点击「下一步」')
  await click('下一步')
  expect(container.querySelector('input[aria-label="电子邮箱"]')).not.toBeNull()
})
it('材料指引：年审补件时按审核意见提供证明，不直接建议跳过', async () => {
  overview.wechat.principal_type = 0
  overview.current!.kind = draft.kind = 'annual'
  overview.current!.state = draft.state = 'refill'
  draft.refs = {}
  draft.form = emptyForm('annual', overview.wechat)
  await open()
  await click('修改并重提')
  expect(materialText('其他资质证明')).toMatch(/按需提供.*审核意见/)
  expect(materialText('其他资质证明')).not.toContain('直接点击')
})
it('材料指引：企业首次认证区分已关联的必传证照与选填资质', async () => {
  await open()
  await click('继续填写')
  expect(materialText('主体证照（营业执照等）')).toMatch(/必传.*已入库 · 已关联材料/)
  expect(materialText('其他资质证明')).toContain('选填')
  expect(materialText('其他资质证明')).not.toContain('直接点击')
})
it.each([false, true])('材料指引：个人认证身份已选择 %s，按微信要求提示一次', async selected => {
  overview.wechat.principal_type = 0
  draft.step = 3
  draft.form = emptyForm('auth', overview.wechat)
  if (selected) {
    draft.form.auth_data.auth_identification = '测试职业'
    draft.refs = { 'auth_ident_material:2': 'proof' }
  }
  await open()
  await click('继续填写')
  expect(materialText('命名证明')).toMatch(/按需提供.*关键词/)
  if (selected) {
    expect(materialText('认证身份证明')).toMatch(/必传.*请提供测试执业证书/)
    expect(materialText('认证身份证明', 1)).not.toMatch(/必传|请提供测试执业证书/)
  } else expect(materialText('认证身份证明')).toMatch(/按需提供.*个人认证身份/)
})
it('材料指引：备案负责人变更时更新对应授权书要求', async () => {
  overview.current!.kind = draft.kind = 'icp'
  draft.step = 2
  await open()
  await click('继续填写')
  expect(materialText('主体负责人证件正面')).toContain('必传')
  expect(materialText('主体负责人授权书')).toMatch(/按需提供.*负责人不是法定代表人时/)
  await type(container.querySelectorAll<HTMLInputElement>('input[aria-label="姓名"]')[1], '乙')
  expect(materialText('小程序负责人授权书')).toContain('必传')
  expect(materialText('主体负责人授权书')).toContain('按需提供')
})
it('材料指引：代办个人备案时说明居住证所属人', async () => {
  overview.wechat.principal_type = 0
  overview.current!.kind = draft.kind = 'icp'
  draft.refs = {}
  await open()
  await click('继续填写')
  expect(materialText('居住证')).toContain('备案主体本人的有效居住证')
})
it('材料指引：二合一分开说明审批文件和地区补件', async () => {
  overview.current!.kind = draft.kind = 'combined'
  draft.step = 3
  draft.form.icp_applets.base_info.nrlx_details = [{ type: 1 }]
  await open()
  await click('继续填写')
  expect(materialText('前置审批文件')).toMatch(/必传.*审批号/)
  await click('展开')
  expect(materialText('承诺视频')).toMatch(/按需提供.*录制.*MP4/)
  expect(materialText('手持证件照')).toContain('小程序负责人手持本人证件')
})
it('授权失效时只提示重新授权，避免查询或写入', async () => {
  await open(0)
  expect(container.textContent).toContain('重新授权')
  expect(request).not.toHaveBeenCalled()
})
it('首建先带当前页面归属，在返回草稿上沿用申请编号和版本', async () => {
  overview.current = undefined
  overview.actions = ['auth']
  await open()
  await click('开始办理')
  const [, init] = request.mock.calls.find(([url]) => url.endsWith('/draft'))!
  expect(JSON.parse(String(init.body))).toMatchObject({ ownership: '1798250000123456', id: '', revision: 0, kind: 'auth' })
  expect(new Headers(init.headers).get('X-Workspace-Request')).toBe('1')
  await click('下一步')
  expect(JSON.parse(String(request.mock.calls.at(-1)![1].body))).toMatchObject({ id: '9007199254740993', revision: 8, step: 2 })
})
it('仅办理可继续草稿及直传，不显示原件或资料库，切步沿用绑定返回的版本', async () => {
  await open()
  expect(container.textContent).toContain('继续填写')
  await click('继续填写')
  expect(container.textContent).not.toContain('从资料库选择')
  const input = container.querySelector<HTMLInputElement>('input[type=file]')!
  Object.defineProperty(input, 'files', { value: [new File(['png'], 'test.png', { type: 'image/png' })] })
  await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })))
  const calls = request.mock.calls
  expect(JSON.parse(String(calls.find(([url]) => url.endsWith('/upload-confirm'))![1].body))).toEqual({
    slot: 'license', id: '9007199254740993', revision: 7, key: 'private', ticket: 'ticket',
  })
  expect(calls.find(([url]) => url === 'https://storage.test')![1].credentials).toBe('omit')
  expect(container.textContent).toContain('已入库')
  expect(container.textContent).not.toContain('test.png')
  await click('下一步')
  expect(JSON.parse(String(calls.at(-1)![1].body))).toMatchObject({ revision: 9, step: 2 })
})
it('切步保存冲突时保留输入，显示最近操作人，不自动重试', async () => {
  draft.step = 2
  draft.form.auth_data.contact_info = { name: '张三', email: 'test@example.org', mobile: '****1234' }
  await open()
  await click('继续填写')
  await type(container.querySelector<HTMLInputElement>('input[aria-label="电子邮箱"]')!, 'new@example.org')
  overview.current!.updated_by = '另一位管理员'
  request.mockResolvedValueOnce(Response.json({ code: 409, subCode: 40900, message: '草稿已变更' }))
  await click('下一步')
  expect(container.textContent).toContain('草稿已变更')
  expect(container.textContent).toContain('另一位管理员')
  expect(container.querySelector<HTMLInputElement>('input[aria-label="电子邮箱"]')?.value).toBe('new@example.org')
  expect(request.mock.calls.filter(([url]) => url.endsWith('/draft'))).toHaveLength(1)
})
it('自动保存期间合并后续输入，使用上一笔修订号且不交叉提交', async () => {
  draft.step = 2
  await open()
  await click('继续填写')
  const el = container.querySelector<HTMLInputElement>('input[aria-label="姓名"]')!
  let release!: (r: Response) => void
  request.mockImplementationOnce(() => new Promise<Response>(r => { release = r }))
  await type(el, '林')
  await act(async () => { await new Promise(r => setTimeout(r, 850)) })
  await type(el, '林先')
  await type(el, '林先生')
  const writes = () => request.mock.calls.filter(([url]) => url.endsWith('/draft'))
  expect(writes()).toHaveLength(1)
  await act(async () => { release(ok({ ...draft, revision: 8 })) })
  await act(async () => { await new Promise(r => setTimeout(r, 850)) })
  expect(writes()).toHaveLength(2)
  expect(JSON.parse(String(writes()[1][1].body))).toMatchObject({ revision: 8, form: { auth_data: { contact_info: { name: '林先生' } } } })
})
it('更换负责人立即解除旧证件、手机和手持照，不影响另一人', () => {
  const f = emptyForm('combined', overview.wechat)
  f.icp_applets.principal_info = { name: '张三', certificate_number: '****1234', mobile: '****8888', email: 'old@example.org', certificate_type: 1 }
  const refs = { applet_front: 'bound', applet_back: 'bound', holding_photo: 'bound', applet_authorization: 'bound', subject_front: 'bound' }
  editPerson(f, refs, 'applet_principal', 'name', '李四')
  expect(f.icp_applets.principal_info).toEqual({ name: '李四', certificate_type: 1 })
  expect(refs).toEqual({ subject_front: 'bound' })
})
it('已付费且认证通过的二合一补件保留原单，不提供再次支付或另起申请', async () => {
  Object.assign(overview.current!, { kind: 'combined', state: 'refill', paid: true, auth_passed: true, actions: ['refill'], pay_url: 'https://pay.weixin.qq.com/' })
  await open()
  expect(container.textContent).toContain('已支付')
  expect(container.textContent).toContain('修改并重提')
  expect(container.textContent).not.toContain('开始办理')
  expect(container.querySelector('a[href*="pay.weixin"]')).toBeNull()
})

it('已有草稿换人后不会沿用掩码，校验失败聚焦首项并保留现场', async () => {
  draft.step = 2
  draft.form.auth_data.contact_info = { name: '张三', email: 'old@example.org', mobile: '****8888' }
  await open()
  await click('继续填写')
  await type(container.querySelector<HTMLInputElement>('input[aria-label="姓名"]')!, '李四')
  const email = container.querySelector<HTMLInputElement>('input[aria-label="电子邮箱"]')!
  expect(email.value).toBe('')
  expect(container.querySelector<HTMLInputElement>('input[aria-label="联系电话"]')?.value).toBe('')
  await click('下一步')
  await act(async () => { await new Promise(r => requestAnimationFrame(r)) })
  expect(document.activeElement).toBe(email)
  expect(container.textContent).toContain('请填写电子邮箱')
})
it('旧核对页发现版本冲突，不发起写入即可返回最新进度', async () => {
  draft.step = 4
  await open()
  overview.current!.revision++
  await click('继续填写')
  expect(container.textContent).toContain('版本已变化')
  expect(container.textContent).not.toContain('确认提交')
  await click('返回办理首页')
  expect(request.mock.calls.some(([, init]) => init.method === 'POST')).toBe(false)
})
it('当前申请不可改时查看脱敏进度，不能进入申请或提取微信待办', async () => {
  overview.manage = false
  overview.current = { ...overview.current!, state: 'paying', draft: undefined, actions: null }
  await open()
  expect(container.textContent).toContain('仅可查看进度')
  expect(container.textContent).not.toMatch(/继续填写|删除草稿|资料库|前往微信支付/)
})
it('补件只按微信提供的动作提交原申请和当前修订号', async () => {
  Object.assign(draft, { step: 4, kind: 'combined', state: 'refill' })
  draft.form.auth_data.contact_info = { name: '张三', email: 'test@example.org' }
  draft.form.icp_subject.base_info.type = 4
  draft.refs = { license: 'bound', subject: 'bound', subject_principal: 'bound', applet_principal: 'bound',
    subject_front: 'bound', subject_back: 'bound', applet_front: 'bound', applet_back: 'bound' }
  Object.assign(overview.current!, { kind: 'combined', state: 'refill', paid: true, auth_passed: true, actions: ['refill'], verification: 'verified' })
  await open()
  await click('修改并重提')
  expect(container.textContent).toContain('修改认证资料不会影响已通过的认证')
  await click('确认补件并重提')
  const calls = request.mock.calls.filter(([url]) => url.endsWith('/actions'))
  expect(calls).toHaveLength(1)
  expect(JSON.parse(String(calls[0][1].body))).toEqual({ id: '9007199254740993', revision: 7, action: 'refill' })
})
it('上传确认冲突提示已入库且未绑定，禁止覆盖新版本', async () => {
  await open()
  await click('继续填写')
  request.mockResolvedValueOnce(ok({ provider: 'oss', fields: { key: 'x' }, url: 'https://storage.test', ticket: 'ticket' }))
    .mockResolvedValueOnce(new Response(''))
    .mockResolvedValueOnce(Response.json({ code: 409, message: '文件已入库，申请已变更，未能关联' }))
  const input = container.querySelector<HTMLInputElement>('input[type=file]')!
  Object.defineProperty(input, 'files', { value: [new File(['png'], 'test.png', { type: 'image/png' })] })
  await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })))
  expect(container.textContent).toContain('未能关联')
  await click('下一步')
  expect(request.mock.calls.some(([url]) => url.endsWith('/draft'))).toBe(false)
})
it('认证和备案所需资料分开显示，备案填写以微信字典为准', async () => {
  Object.assign(draft, { kind: 'icp', form: emptyForm('icp', overview.wechat) })
  overview.current!.kind = 'icp'
  await open()
  await click('继续填写')
  expect(container.textContent).not.toContain('认证主体类型')
  expect(container.textContent).toContain('单位性质')
  expect(container.textContent).toContain('主体证件号码')
  expect(request.mock.calls.filter(([url]) => url.includes('/options?')).map(([url]) => url.split('=')[1]).sort())
    .toEqual(['certificates', 'districts', 'subjects'])
})
it('多人操作时等待自动保存和排队的输入，切步前不能并行发送重复版本', async () => {
  draft.step = 2
  draft.form.auth_data.contact_info = { name: '张三', email: 'old@example.com' }
  await open()
  await click('继续填写')
  const el = container.querySelector<HTMLInputElement>('input[aria-label="电子邮箱"]')!
  let release!: (r: Response) => void, second!: (r: Response) => void
  request.mockImplementationOnce(() => new Promise<Response>(r => { release = r }))
    .mockImplementationOnce(() => new Promise<Response>(r => { second = r }))
  await type(el, 'new@example.org')
  await act(async () => { await new Promise(r => setTimeout(r, 650)) })
  await type(el, 'next@example.org')
  await act(async () => { await new Promise(r => setTimeout(r, 650)) })
  const writes = () => request.mock.calls.filter(([url]) => url.endsWith('/draft'))
  await click('下一步')
  await act(async () => { release(ok({ ...draft, revision: 8 })) })
  expect(writes()).toHaveLength(2)
  await act(async () => { second(ok({ ...draft, revision: 9 })) })
  expect(writes().map(([, init]) => JSON.parse(String(init.body)).revision)).toEqual([7, 8, 9])
})

it('微信状态局部查询失败后保留上次核实的结果并注明，允许重试', async () => {
  overview.wechat.verified = true
  overview.wechat.icp_status = 6
  overview.wechat.record_number = '浙ICP备示例号'
  await open()
  request.mockResolvedValueOnce(ok({ ...overview, wechat: {
    checked_at: '2026-12-23T02:30:00Z', auth_error: '认证读取失败', icp_error: '备案读取失败',
  } }))
  await click('刷新状态')
  expect(container.textContent).toContain('认证读取失败')
  expect(container.textContent).toContain('备案读取失败')
  expect(container.textContent).toContain('上次核实')
  expect(container.textContent).toContain('浙ICP备示例号')
  expect(container.textContent).toContain('已认证')
})

it('上传未完成时离开当前账号，不再确认旧草稿材料', async () => {
  await open()
  await click('继续填写')
  let finish!: (response: Response) => void
  request.mockResolvedValueOnce(ok({ provider: 'oss', fields: { key: 'a' }, url: 'https://storage.test', ticket: 'ticket' }))
    .mockImplementationOnce(() => new Promise<Response>(resolve => { finish = resolve }))
  const file = container.querySelector<HTMLInputElement>('input[type=file]')!
  Object.defineProperty(file, 'files', { value: [new File(['png'], 'test.png', { type: 'image/png' })] })
  await act(async () => file.dispatchEvent(new Event('change', { bubbles: true })))
  await act(async () => root.render(null))
  await act(async () => finish(new Response('')))
  expect(request.mock.calls.some(([url]) => url.endsWith('/upload-confirm'))).toBe(false)
})

it('材料直传失败留在文件位重试，不把失败误报为保存成功', async () => {
  await open()
  await click('继续填写')
  request.mockResolvedValueOnce(ok({ provider: 'oss', fields: { key: 'a' }, url: 'https://storage.test', ticket: 'ticket' }))
    .mockResolvedValueOnce(new Response('', { status: 500 }))
  const file = container.querySelector<HTMLInputElement>('input[type=file]')!
  Object.defineProperty(file, 'files', { value: [new File(['png'], 'test.png', { type: 'image/png' })] })
  await act(async () => file.dispatchEvent(new Event('change', { bubbles: true })))
  expect(container.textContent).toContain('重新上传')
  expect(container.textContent).not.toContain('重试保存')
})

it('核对时资料库已删除主体证明，提示补交并回到对应步骤', async () => {
  draft.step = 4
  draft.refs = {}
  await open()
  await click('继续填写')
  expect(container.textContent).toContain('需要补充主体资料')
  expect(container.textContent).not.toContain('确认提交')
  await click('补充资料')
  expect(JSON.parse(String(request.mock.calls.at(-1)![1].body))).toMatchObject({ step: 1, revision: 7 })
})

it.each(['授权书', '独立法人资料'])('核对页及时提示补交已被删除的%s', async deleted => {
  Object.assign(draft, { step: 4, kind: 'icp' })
  draft.refs = { license: 'bound', subject: 'bound', subject_principal: 'bound', applet_principal: 'bound',
    subject_front: 'bound', subject_back: 'bound', applet_front: 'bound', applet_back: 'bound' }
  const owner = { name: '原负责人', certificate_number: '****1234' }
  draft.form.icp_subject.principal_info = owner
  draft.form.icp_applets.principal_info = deleted === '授权书' ? { name: '新负责人', certificate_number: '****1234' } : owner
  if (deleted === '独立法人资料') draft.form.icp_subject.legal_person_info = {}
  Object.assign(overview.current!, { kind: 'icp', actions: ['verify'] })
  await open()
  await click('继续填写')
  expect(container.textContent).not.toContain('发起管理员核验')
  await click('补充资料')
  const writes = request.mock.calls.filter(([url]) => url.endsWith('/draft'))
  expect(JSON.parse(String(writes[0][1].body))).toMatchObject({ step: 2 })
})

it.each(['解除关联', '下一步'])('保存失败重试保留原来的%s操作参数', async operation => {
  await open()
  await click('继续填写')
  request.mockResolvedValueOnce(Response.json({ code: 502, message: '暂时失败' }))
  await click(operation)
  await click('重试保存')
  const writes = request.mock.calls.filter(([url]) => url.endsWith('/draft')).map(([, init]) => JSON.parse(String(init.body)))
  expect(writes[0]).toMatchObject(operation === '下一步' ? { step: 2 } : { remove: ['license'] })
  expect(writes[1]).toEqual(writes[0])
})

it('站内切页拦下防抖中的输入，确认保存后才离开', async () => {
  draft.step = 2
  await open()
  await click('继续填写')
  await type(container.querySelector<HTMLInputElement>('input[aria-label="姓名"]')!, '李四')
  await act(async () => { await router.navigate('/other') })
  expect(router.state.location.pathname).toBe(path)
  let release!: (r: Response) => void
  request.mockImplementationOnce(() => new Promise<Response>(r => { release = r }))
  await click('保存并离开')
  expect([...document.querySelectorAll('button')].find(b => b.textContent === '继续编辑')?.disabled).toBe(true)
  expect(document.querySelector('.ant-modal-close')).toBeNull()
  await act(async () => { release(ok({ ...draft, revision: 8 })) })
  const writes = request.mock.calls.filter(([url]) => url.endsWith('/draft'))
  expect(writes).toHaveLength(1)
  expect(JSON.parse(String(writes[0][1].body))).toMatchObject({ form: { auth_data: { contact_info: { name: '李四' } } } })
  expect(router.state.location.pathname).toBe('/other')
})
it('站内切页在保存失败后仍提示，明确放弃后离开', async () => {
  draft.step = 2
  await open()
  await click('继续填写')
  await type(container.querySelector<HTMLInputElement>('input[aria-label="姓名"]')!, '李四')
  request.mockResolvedValueOnce(Response.json({ code: 502, message: '保存失败' }))
  await click('保存并退出')
  await act(async () => { await router.navigate('/other') })
  expect(router.state.location.pathname).toBe(path)
  await click('放弃并离开')
  expect(router.state.location.pathname).toBe('/other')
  expect(request.mock.calls.filter(([url]) => url.endsWith('/draft'))).toHaveLength(1)
})

it('复用失败后重试仍指向所选资料的字符串编号', async () => {
  overview.view = true
  draft.refs = {}
  await open()
  await click('继续填写')
  request.mockResolvedValueOnce(ok({ items: [{ id: '9007199254741111', name: '新证照', state: 'active', purpose: 'license',
    category: 'file', updated_at: draft.updated_at }], total: 1, delete: false }))
  await click('从资料库选择')
  request.mockResolvedValueOnce(Response.json({ code: 502, message: '请重试' }))
  await click('选择')
  await click('重试保存')
  const writes = request.mock.calls.filter(([url]) => url.endsWith('/draft')).map(([, init]) => JSON.parse(String(init.body)))
  expect(writes[0]).toMatchObject({ reuse: { license: '9007199254741111' } })
  expect(writes[1]).toEqual(writes[0])
})

it('仅有备案权限时，依据微信单位性质字典在核对页检查负责人授权书', async () => {
  overview.wechat.principal_type = undefined
  Object.assign(draft, { step: 4, kind: 'icp' })
  draft.refs = { license: 'bound', subject: 'bound', subject_principal: 'bound', applet_principal: 'bound',
    subject_front: 'bound', subject_back: 'bound', applet_front: 'bound', applet_back: 'bound' }
  draft.form.icp_subject.base_info.type = 2
  draft.form.icp_subject.principal_info = { name: '甲', certificate_number: '****1234' }
  draft.form.icp_applets.principal_info = { name: '乙', certificate_number: '****5678' }
  Object.assign(overview.current!, { kind: 'icp', actions: ['verify'] })
  await open()
  request.mockResolvedValueOnce(ok([{ type: 2, name: '企业' }])).mockResolvedValueOnce(ok(overview))
  await click('继续填写')
  expect(container.textContent).toContain('补充资料')
  expect(container.textContent).not.toContain('发起管理员核验')
})

it('二合一跨端接续旧草稿，按单位性质修正认证类型并保留已复用材料', async () => {
  Object.assign(draft, { kind: 'combined', step: 4 })
  draft.form.auth_data.customer_type = 1
  draft.form.auth_data.contact_info = { name: '张三', email: 'test@example.org' }
  draft.form.icp_subject.base_info = { name: '示例公司', type: 17, province: '10', city: '11', district: '12', address: '地址' }
  draft.form.icp_subject.organize_info = { certificate_type: 8, certificate_address: '地址', certificate_number: '****1234' }
  draft.refs = { license: '42', subject: '2', subject_principal: '3', applet_principal: '4',
    subject_front: '5', subject_back: '6', applet_front: '7', applet_back: '8' }
  Object.assign(overview.current!, { kind: 'combined', actions: ['verify'] })

  await open()
  await click('继续填写')
  await click('核对主体')
  expect(container.textContent).toContain('认证主体类型随单位性质确定 · 个体工商户')
  expect(container.querySelector('[aria-label="认证主体类型"]')).toBeNull()
  await click('下一步')
  const [, init] = request.mock.calls.filter(([url]) => url.endsWith('/draft')).at(-1)!
  expect(JSON.parse(String(init.body))).toMatchObject({ step: 2, form: {
    auth_data: { customer_type: 12 }, icp_subject: { organize_info: { certificate_number: '****1234' } },
  } })
  expect(container.textContent.match(/已入库 · 已关联材料/g)).toHaveLength(4)
})

it('二合一尚未选择单位性质时不默认企业，单独认证保留主体选择', () => {
  expect(emptyForm('combined', overview.wechat).auth_data.customer_type).toBeUndefined()
  expect(emptyForm('auth', overview.wechat).auth_data.customer_type).toBe(1)
})

it('更换兼任法人的主体负责人解除两份授权书，更换主体时解除居住证', () => {
  const f = emptyForm('combined', overview.wechat)
  f.icp_subject.principal_info = { name: '甲', certificate_number: '****5678' }
  const refs = { subject_authorization: '1', applet_authorization: '2', applet_front: '3', residence_permit: '4' }
  editPerson(f, refs, 'subject_principal', 'name', '乙')
  expect(refs).toEqual({ applet_front: '3', residence_permit: '4' })
  clearSubject(f, refs)
  expect(refs).toEqual({})
})

it.each(['姓名', '证件号码', '改为主体负责人'])('更改法人%s后立即解除两份授权书，保留其他证件', async field => {
  Object.assign(draft, { kind: 'icp', step: 2 })
  draft.form.icp_subject.legal_person_info = { name: '甲', certificate_number: '****5678' }
  draft.refs = { legal_person: '1', subject_authorization: '2', applet_authorization: '3', subject_front: '4' }
  overview.current!.kind = 'icp'
  await open()
  await click('继续填写')
  expect(container.textContent.match(/解除关联/g)).toHaveLength(3)
  if (field === '改为主体负责人') await act(async () => container.querySelector<HTMLInputElement>('input[type=checkbox]')!.click())
  else await type(container.querySelector<HTMLInputElement>(`input[aria-label="${field}"]`)!, field === '姓名' ? '乙' : '987654')
  expect(container.textContent.match(/解除关联/g)).toHaveLength(1)
  if (field === '姓名') expect(container.querySelector<HTMLInputElement>('input[aria-label="证件号码"]')?.value).toBe('')
})

it('取消失败操作后继续防抖保存本地输入', async () => {
  draft.step = 2
  draft.form.auth_data.contact_info = { name: '甲', email: 'old@example.org' }
  await open()
  await click('继续填写')
  await type(container.querySelector<HTMLInputElement>('input[aria-label="电子邮箱"]')!, 'next@example.org')
  request.mockResolvedValueOnce(Response.json({ code: 502, message: '保存中断' }))
  await click('下一步')
  await click('取消本次操作')
  await act(async () => { await new Promise(r => setTimeout(r, 750)) })
  const writes = request.mock.calls.filter(([url]) => url.endsWith('/draft'))
  expect(writes).toHaveLength(2)
  expect(JSON.parse(String(writes[1][1].body))).toMatchObject({ step: 2, revision: 7, form: { auth_data: { contact_info: { email: 'next@example.org' } } } })
})

it('先保存新手机号再解除证件关联，采用服务端掩码和清理后的引用', async () => {
  Object.assign(draft, { kind: 'icp', step: 2, refs: { subject_front: 'bound' } })
  overview.current!.kind = 'icp'
  await open()
  await click('继续填写')
  const mobile = () => container.querySelector<HTMLInputElement>('input[aria-label="联系电话"]')!
  await type(mobile(), '13800005678')
  await click('解除关联')
  expect(mobile().value).toBe('****5678')
  expect(container.textContent).not.toContain('解除关联')
})
