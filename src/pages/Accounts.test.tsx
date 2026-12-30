// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Route, Routes, useParams } from 'react-router-dom'
import { beforeEach, expect, it, vi } from 'vitest'
import type { WorkspaceDetail } from '../lib/model'
import { AccountDetail, useWeChatAccount } from './Accounts'
import { MPCategories } from './MPCategories'

const { read } = vi.hoisted(() => ({ read: vi.fn() }))
vi.mock('../lib/useRequest', () => ({ useRequest: read }))

const version = {
  id: '9007199254740997', audit_id: '9007199254740993', stage: 'released', user_version: '2.7.9',
  user_desc: '修复展示问题', audit_reason: '', committed_at: '2025-03-01T00:00:00Z',
  audited_at: '2025-03-02T00:00:00Z', released_at: '2025-03-03T00:00:00Z',
  created_at: '2025-03-01T00:00:00Z', updated_at: '2025-03-03T00:00:00Z',
  auto_release: false, auto_release_status: 'none', auto_release_error: '',
}
const reviewing = {
  ...version, id: '9007199254740998', audit_id: '9007199254740995', stage: 'auditing', user_version: '3.0.0',
  audited_at: '2022-01-01T00:00:00Z', released_at: null, note: '审核已由管理员撤回', auto_release: true,
}
const failed = {
  ...version, id: '9007199254740999', audit_id: '9007199254740996', stage: 'audit_expired', user_version: '2.9.0',
  released_at: null, auto_release: true, auto_release_status: 'failed', auto_release_error: '微信拒绝发布，请检查小程序设置',
}

beforeEach(() => {
  read.mockReset().mockImplementation((request: string | null) => {
    const path = request?.split('?')[0]
    const accountType = path?.includes('/wx-mini') ? 2 : path?.includes('/wx-official') ? 1 : 0
    let data: unknown = { appid: path?.split('/').at(-1), account_type: accountType, auth_status: 1 }
    if (path?.endsWith('/open-accounts')) data = { groups: [{ name: '会员中心', open_appid: 'wxOpen' }],
      accounts: [{ appid: 'wx-mini', state: 'bound', open_appid: 'wxOpen', actions: [] }] }
    if (path?.endsWith('/auto-reply')) data = { enabled: true, version: 1, rules: [{ name: '营业时间', enabled: true, trigger: 'exact', keywords: ['开门'], reply: { type: 'text', content: '上午九点' } }] }
    if (path?.endsWith('/funcinfo')) data = { func_ids: accountType === 2 ? [17, 195] : [1, 17] }
    if (path?.endsWith('/slots')) data = { trial: null, auditing: null, approved: null, released: null }
    if (path?.endsWith('/versions')) data = { items: [version, reviewing, failed], total: 3 }
    if (path?.endsWith('/categories')) data = { limit: 5, quota: 2, category_limit: 10, categories: [
      { first: 1, second: 2, first_name: '教育', second_name: '在线教育', audit_status: 2, audit_reason: '许可证过期' },
      { first: 1, second: 3, first_name: '教育', second_name: '留学', audit_status: 1 },
      { first: 1, second: 4, first_name: '教育', second_name: '培训', audit_status: 3 },
    ] }
    if (path?.endsWith('/privacy')) data = {
      code_exist: 1, update_time: 0, privacy_list: [], privacy_desc: [],
      owner_setting: { contact_email: 'privacy@example.com' },
      setting_list: [{ privacy_key: 'Album', privacy_label: '相册', privacy_text: '用于保存作品' }],
    }
    if (path?.endsWith('/audits')) data = { items: [version, reviewing, failed], total: 3 }
    return [{ status: 'success', data }, () => {}]
  })
})

const workspace: WorkspaceDetail = { tenant_id: '100', name: '示例工作空间', status: 1, permissions: [], role: 'user' }

function AccountDetailPage({ permissions, role }: { permissions: string[]; role: WorkspaceDetail['role'] }) {
  const { appid } = useParams()
  const profileRequest = useWeChatAccount(workspace.tenant_id, appid)
  return <AccountDetail workspace={{ ...workspace, role, permissions }} profileRequest={profileRequest} onReauthorize={vi.fn()} onRemoved={vi.fn()} />
}

function renderDetail(appid: string, detail = 'permissions', permissions: string[] = [], role = workspace.role) {
  return renderToStaticMarkup(<MemoryRouter initialEntries={[`/tenants/100/authorizers/${appid}/${detail}`]}>
    <Routes><Route path="/tenants/:tid/authorizers/:appid/:detail" element={<AccountDetailPage permissions={permissions} role={role} />} /></Routes>
  </MemoryRouter>)
}

function mockSlots(overrides: Record<string, unknown>) {
  const defaultRead = read.getMockImplementation()!
  read.mockImplementation((request: string | null) => request?.endsWith('/slots')
    ? [{ status: 'success', data: { trial: null, auditing: null, approved: null, released: null, ...overrides } }, () => {}]
    : defaultRead(request))
}

it('展示授权给服务商的小程序权限集名称，保留未知权限的编号', () => {
  const page = renderDetail('wx-mini')
  expect(page).toContain('已授权给服务商的权限集')
  expect(page).toContain('获取小程序码')
  expect(page).toContain('ID 17')
  expect(page.indexOf('ID 17')).toBeLessThan(page.indexOf('获取小程序码'))
  expect(page).toContain('名称暂未收录')
  expect(page).toContain('ID 195')
})

it('公众号使用对应的权限集名称', () => {
  const page = renderDetail('wx-official')
  expect(page).toContain('消息管理')
  expect(page).not.toContain('获取小程序码')
})

it('账号类型待识别时只确认权限集编号', () => {
  const page = renderDetail('wx-unknown')
  expect(page).toContain('名称暂未收录')
  expect(page).toContain('ID 1')
  expect(page).not.toContain('消息管理')
})

it.each(['wx-mini', 'wx-official'])('%s 仅允许有授权权限的成员同步微信资料', appid => {
  expect(renderDetail(appid, 'overview', ['authorizer.authorize'])).toContain('同步微信资料')
  expect(renderDetail(appid, 'overview', ['token.refresh'])).not.toContain('同步微信资料')
})

it('授权失效时保留重新授权入口，隐藏资料同步', () => {
  read.mockReturnValueOnce([{ status: 'success', data: { appid: 'wx-mini', account_type: 2, auth_status: 0 } }, vi.fn()])
  const page = renderDetail('wx-mini', 'overview', ['authorizer.authorize'])
  expect(page).toContain('重新授权')
  expect(page).not.toContain('同步微信资料')
})

it('旧域名链接显示账号概览且不查询设置', () => {
  const page = renderDetail('wx-mini', 'domain')
  expect(page).toContain('账号信息')
  expect(page).not.toContain('>域名<')
  expect(read).not.toHaveBeenCalledWith('/tenants/100/authorizers/wx-mini/domain')
  expect(read).not.toHaveBeenCalledWith('/tenants/100/authorizers/wx-mini/privacy?privacy_ver=1')
})

it('小程序隐私深链默认查询现网版并展示只读设置', () => {
  const page = renderDetail('wx-mini', 'privacy')
  expect(page).toContain('用户隐私保护指引')
  expect(page).not.toContain('由服务商维护')
  expect(page).toContain('用于保存作品')
  expect(page).not.toContain('编辑开发版指引')
  expect(read).toHaveBeenCalledWith('/tenants/100/authorizers/wx-mini/privacy?privacy_ver=1')
})

it('线上版本在审核记录里显示审核通过并保留完整审核单号', () => {
  const page = renderDetail('wx-mini', 'audits')
  expect(page).toContain('审核通过')
  expect(page).not.toContain('已发布')
  expect(page).toContain('9007199254740993')
})

it('待发布和线上版分别展示各自的空态', () => {
  const page = renderDetail('wx-mini', 'versions')
  expect(page).toContain('审核通过后可发布')
  expect(page).toContain('尚未发布版本')
  expect(page).not.toContain('回退版本')
})

it('重新提审时不把上一次审核的反馈显示在新审核单中', () => {
  const page = renderDetail('wx-mini', 'audits')
  const reviewing = page.split('</tr>').find(row => row.includes('9007199254740995'))
  expect(reviewing).toContain('审核中')
  expect(reviewing).not.toContain('审核已由管理员撤回')
  expect(reviewing).not.toContain('2022')
})

it('没有发布权限时只读展示本次审核的自动发布设置和历史结果', () => {
  const page = renderDetail('wx-mini', 'audits', ['mp.audit'])
  expect(page).toContain('自动发布')
  expect(page).toContain('已开启')
  expect(page).toContain('未开启')
  expect(page).toContain('自动发布失败')
  expect(page).toContain(failed.auto_release_error)
  expect(page).not.toContain('role="switch"')
})

it('审核列表只允许有发布权限的成员修改审核中记录', () => {
  const page = renderDetail('wx-mini', 'audits', ['mp.release'])
  const activeRow = page.split('</tr>').find(row => row.includes(reviewing.audit_id))
  expect(activeRow).toContain('role="switch"')
  expect(activeRow).toContain('aria-checked="true"')
  expect(page.match(/role="switch"/g)).toHaveLength(1)
})

it('审核中卡片和版本列表都可修改同一次审核的自动发布设置', () => {
  mockSlots({ auditing: reviewing })
  const page = renderDetail('wx-mini', 'versions', ['mp.release'])
  expect(page.match(/role="switch"/g)).toHaveLength(2)
  expect(page.match(/role="switch" aria-checked="true"/g)).toHaveLength(2)
})

it('失效待发布版在版本记录显示已被替代，在审核记录仍显示审核通过', () => {
  const versions = renderDetail('wx-mini', 'versions')
  const audits = renderDetail('wx-mini', 'audits')
  expect(versions.split('</tr>').find(row => row.includes(failed.user_version))).toContain('已被替代')
  expect(audits.split('</tr>').find(row => row.includes(failed.audit_id))).toContain('审核通过')
})

it('版本记录只给有微信反馈的驳回版本提供查看原因入口', () => {
  const rejected = { ...version, stage: 'audit_fail', audit_reason: '服务类目不符\n请补充资质' }
  const items = [rejected, { ...rejected, id: '2', user_version: '2.7.8', audit_reason: '  ' }, reviewing, failed]
  const defaultRead = read.getMockImplementation()!
  read.mockImplementation((request: string | null) => request?.includes('/versions?')
    ? [{ status: 'success', data: { items, total: items.length } }, vi.fn()]
    : defaultRead(request))

  const page = renderDetail('wx-mini', 'versions')
  const rows = page.split('</tr>')
  expect(rows.find(row => row.includes(rejected.user_version))).toContain('查看原因')
  expect(rows.find(row => row.includes('2.7.8'))).toContain('暂无驳回原因')
  expect(page.match(/查看原因/g)).toHaveLength(1)
})

it('微信反馈摘要只显示文字，展开后保留换行和强调并过滤危险内容', () => {
  const audit_reason = '类目信息不符合规则:<br>(1)请补充<strong onclick="alert(1)">资质</strong>\n请重新提交<script>alert(2)</script>'
  const items = [{ ...version, stage: 'audit_fail', audit_reason }]
  const defaultRead = read.getMockImplementation()!
  read.mockImplementation((request: string | null) => request?.includes('/audits?')
    ? [{ status: 'success', data: { items, total: 1 } }, vi.fn()]
    : defaultRead(request))

  const page = document.createElement('div')
  page.innerHTML = renderDetail('wx-mini', 'audits')
  const feedback = page.querySelector('details.account-audit-feedback')!
  expect(feedback.querySelector('.account-audit-preview')?.textContent).toBe('类目信息不符合规则: (1)请补充资质 请重新提交')
  expect(feedback.innerHTML).toContain('类目信息不符合规则:<br>(1)请补充<strong>资质</strong>\n请重新提交')
  expect(feedback.innerHTML).not.toContain('alert')
})

it.each(['versions', 'audits'])('%s 列表首列显示序号', detail => {
  const firstHeading = renderDetail('wx-mini', detail).split('</th>')[0]
  expect(firstHeading).toContain('序号')
})

it('发布中超过 60 秒提示同步审核并禁用手动发布', () => {
  mockSlots({ approved: { ...failed, stage: 'audit_ok', auto_release_status: 'running' } })
  const page = renderDetail('wx-mini', 'versions', ['mp.audit', 'mp.release'])
  expect(page).toContain('发布中')
  expect(page).toContain('请同步审核并核对微信侧线上版本')
  expect(page).toMatch(/<button [^>]*disabled=""[^>]*><span>发布中<\/span><\/button>/)
})

it('没有同步审核权限时提示联系有权限的成员核对', () => {
  mockSlots({ approved: { ...failed, stage: 'audit_ok', auto_release_status: 'running' } })
  const page = renderDetail('wx-mini', 'versions', ['mp.release'])
  expect(page).toContain('请联系有审核权限的成员同步审核并核对微信侧线上版本')
})

it('待发布卡片保留自动发布失败原因和手动发布入口', () => {
  mockSlots({ approved: { ...failed, stage: 'audit_ok' } })
  const page = renderDetail('wx-mini', 'versions', ['mp.release']).split('版本记录')[0]
  expect(page).toContain('自动发布失败')
  expect(page).toContain(failed.auto_release_error)
  expect(page).toContain('发布版本')
})

it('提交代码和提交审核在体验版内按顺序排列', () => {
  const page = renderDetail('wx-mini', 'versions', ['mp.code.commit', 'mp.audit'])
  const trial = page.split('account-version-slot"><h3>体验版</h3>')[1]?.split('account-version-slot')[0]
  expect(trial).toContain('提交代码')
  expect(trial).toContain('提交审核')
  expect(trial!.indexOf('提交代码')).toBeLessThan(trial!.indexOf('提交审核'))
})

it.each([['wx-official', 'privacy'], ['wx-mini', 'dispatch'], ['wx-mini', 'unknown']])(
  '无法访问 %s 的 %s 页签时显示概览', (appid, detail) => {
    const page = renderDetail(appid, detail)
    expect(page).toContain('账号信息')
    expect(read.mock.calls.some(([path]) => path?.split('?')[0] === `/tenants/100/authorizers/${appid}/${detail}`)).toBe(false)
    if (detail === 'dispatch') expect(read).not.toHaveBeenCalledWith(`/tenants/100/authorizers/${appid}/endpoint`)
  },
)

it('未启用公众号工作台时不挂载旧的运营页面', () => {
  expect(renderDetail('wx-official')).not.toContain('自定义菜单')
  expect(renderDetail('wx-mini', 'menu')).not.toContain('自定义菜单')
  expect(renderDetail('wx-mini', 'auto-reply')).not.toContain('自动回复')
  const page = renderDetail('wx-official', 'auto-reply', ['oa.reply.manage'])
  expect(page).toContain('请联系管理员检查公众号接入配置、微信工作台和公众号工作台地址')
  expect(page).not.toContain('新建规则')
  expect(read).not.toHaveBeenCalledWith('/tenants/100/authorizers/wx-official/auto-reply')
})

it('服务类目展示驳回原因与主营指引，按权限和审核状态开放操作', () => {
  const page = renderDetail('wx-mini', 'categories', ['mp.category.manage'])
  expect(page).toContain('许可证过期')
  expect(page).toContain('设置主营类目')
  expect(page).toContain('补充资质')
  expect(page.match(/>更换类目</g)).toHaveLength(2)
  expect(renderDetail('wx-mini', 'categories', ['mp.audit'])).toContain('管理服务类目和资质')
  expect(page.match(/>删\s*除</g)).toHaveLength(2)
  expect(renderDetail('wx-mini', 'categories', ['mp.audit'])).not.toContain('补充资质')
  expect(renderDetail('wx-official', 'categories')).not.toContain('服务类目')
})

it.each(['添加类目', '更换类目'])('%s按一级类目展开，只能选择未设置的二级类目', async action => {
  const defaultRead = read.getMockImplementation()!
  const options = [
    { first: 1, first_name: '教育', second: 3, second_name: '留学', groups: [] },
    { first: 2, first_name: '物流服务', second: 5, second_name: '查件', groups: [] },
    { first: 1, first_name: '教育', second: 5, second_name: '在线课程', groups: [] },
  ]
  read.mockImplementation(path => path.endsWith('/options')
    ? [{ status: 'success', data: options }, vi.fn()] : defaultRead(path))
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const computedStyle = window.getComputedStyle
  vi.stubGlobal('getComputedStyle', (element: Element) => computedStyle(element))
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  try {
    await act(async () => root.render(<MPCategories path="/authorizers/wx-mini" canManage />))
    await act(async () => Array.from(host.querySelectorAll('button')).find(b => b.textContent === action)!.click())
    const input = document.querySelector<HTMLInputElement>('#category')!
    await act(async () => { input.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })) })
    const tree = document.querySelector('[role="tree"]')!
    expect(tree?.textContent).toContain('教育')
    expect(tree.textContent).not.toContain('在线课程')
    const clickTitle = (title: string) => act(async () => {
      Array.from(tree.querySelectorAll('span')).find(el => el.textContent === title)!.click()
    })
    await clickTitle('教育')
    expect(tree.textContent).not.toContain('留学')
    expect(tree.textContent).not.toContain('查件')
    await clickTitle('在线课程')
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('教育 / 在线课程')
  } finally {
    await act(async () => root.unmount())
    host.remove()
    vi.unstubAllGlobals()
  }
})

it('授权失效后先重新授权，不向微信读取类目', () => {
  read.mockReturnValueOnce([{ status: 'success', data: { appid: 'wx-mini', account_type: 2, auth_status: 0 } }, vi.fn()])
  const page = renderDetail('wx-mini', 'categories', ['authorizer.authorize', 'mp.category.manage'])
  expect(page).toContain('重新授权')
  expect(page).not.toContain('更换类目')
  expect(read).not.toHaveBeenCalledWith('/tenants/100/authorizers/wx-mini/categories')
})

it('公众号运营启用后，旧自动回复深链显示账号概览', () => {
  const normal = read.getMockImplementation()!
  read.mockImplementation(path => path?.endsWith('/oa-entry')
    ? [{ status: 'success', data: { enabled: true } }, vi.fn()] : normal(path))
  expect(renderDetail('wx-official', 'auto-reply')).toContain('账号概览')
  expect(read).not.toHaveBeenCalledWith('/tenants/100/authorizers/wx-official/auto-reply')
})

it('公众号授权失效时不再检查 OA 运营入口', () => {
  const normal = read.getMockImplementation()!
  read.mockImplementation(path => path?.endsWith('/oa-entry')
    ? [{ status: 'error', error: new Error('此公众号的微信授权已失效') }, vi.fn()] : normal(path))
  read.mockReturnValueOnce([{ status: 'success', data: { appid: 'wx-official', account_type: 1, auth_status: 0 } }, vi.fn()])
  const page = renderDetail('wx-official', 'auto-reply')
  expect(read).not.toHaveBeenCalledWith('/tenants/100/authorizers/wx-official/oa-entry')
  expect(page).toContain('账号概览')
})

it('账号页右侧的公众号主按钮和运营快捷入口都在新标签页打开', () => {
  const normal = read.getMockImplementation()!
  read.mockImplementation(path => path?.endsWith('/oa-entry')
    ? [{ status: 'success', data: { enabled: true } }, vi.fn()] : normal(path))
  const doc = new DOMParser().parseFromString(renderDetail('wx-official', 'overview'), 'text/html')
  for (const page of ['overview', 'content%2Fdrafts', 'menu', 'auto-reply']) {
    const entry = Array.from(doc.links).find(link => link.getAttribute('href') === `/oa-entry?tid=100&appid=wx-official&page=${page}`)
    expect(entry?.getAttribute('target')).toBe('_blank')
    expect(entry?.getAttribute('rel')).toContain('noopener')
    if (page === 'overview') expect(entry?.classList.contains('ant-btn-primary')).toBe(true)
  }
  expect(doc.querySelector('[role="tablist"]')?.textContent).toContain('进入公众号工作台')
  expect(doc.body.textContent).not.toContain('重新授权')
  expect(renderDetail('wx-official', 'overview', ['authorizer.authorize'])).toContain('重新授权')
})

it('缺少开放平台管理权限时，账号概览不读取或展示绑定关系', () => {
  const page = renderDetail('wx-mini', 'overview', ['authorizer.authorize'])
  expect(page).not.toContain('/tenants/100/open-accounts')
  expect(read).not.toHaveBeenCalledWith('/tenants/100/open-accounts')
})

it('账号概览展示所属开放平台及管理入口', () => {
  const page = renderDetail('wx-mini', 'overview', ['open_account.manage'], 'admin')
  expect(page).toContain('会员中心')
  expect(page).toContain('wxOpen')
  expect(page).toContain('/tenants/100/open-accounts')
})

it('用户列表只在获准的小程序下显示', () => {
  expect(renderDetail('wx-mini', 'users', ['mp.users.view'])).toContain('用户列表')
  expect(renderDetail('wx-mini', 'users')).not.toContain('用户列表')
  expect(renderDetail('wx-official', 'users', ['mp.users.view'])).not.toContain('用户列表')
})

it('小程序订阅消息独立页签，服务号两个通知入口仅在 OA 启用时显示', () => {
  const normal = read.getMockImplementation()!
  read.mockImplementation(path => path?.endsWith('/oa-entry')
    ? [{ status: 'success', data: { enabled: true } }, vi.fn()] : normal(path))
  expect(renderDetail('wx-mini')).toContain('订阅消息')
  expect(renderDetail('wx-official')).not.toContain('page=subscription-notices')
  read.mockReturnValueOnce([{ status: 'success', data: { appid: 'wx-official', account_type: 1, service_type: 2, auth_status: 1 } }, vi.fn()])
  const page = renderDetail('wx-official')
  expect(page).toContain('page=subscription-notices')
  expect(page).toContain('page=template-messages')
})
