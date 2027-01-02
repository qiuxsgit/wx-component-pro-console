// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { Tokens } from './Tokens'
import { api } from '../../lib/api'

vi.mock('../../lib/api', async original => ({ ...await original<typeof import('../../lib/api')>(), api: vi.fn() }))

const actions = {
  'key.read': ['list_access_keys', 'preview_key_change'], 'key.policy': ['update_key_policy'], 'key.bind': ['patch_key_bindings'],
  'mp.analytics': ['get_mp_analytics', 'get_analytics_sync_status'],
  'oa.workspace_analytics': ['get_oa_analytics', 'get_analytics_sync_status'],
  'mp.ad_revenue': ['get_ad_revenue', 'get_analytics_sync_status'],
  'analytics.project_filter': ['get_analytics_sync_status'],
  'oa.analytics': ['get_analytics_report'],
  'mp.commit': ['commit_mp_code', 'get_mcp_operation_result'], 'mp.release': ['release_mp_version', 'get_mcp_operation_result'], 'project.create': ['create_project'], 'project.link': ['set_project_authorizers'],
  'oa.insert': ['insert_article_image'], 'oa.image': ['create_image_job'], 'oa.menu_publish': ['publish_menu'],
  'oa.reply_edit': ['update_auto_reply'], 'oa.publish': ['publish_article'], 'oa.mass': ['mass_send'],
  'oa.jobs': ['manage_publish_job'], 'oa.mass_jobs': ['manage_mass_job'],
  'project.read': ['list_projects'], 'project.detail': ['get_project'], 'project.edit': ['create_file'], 'project.delete': ['delete_file'],
  'oa.read': ['get_platform_draft'], 'oa.edit': ['update_platform_article'], 'oa.create': ['create_platform_draft', 'import_wechat_draft'],
  'oa.wechat': ['list_wechat_drafts'], 'oa.push': ['push_platform_draft'], 'mp.read': ['list_templates'], 'account.read': ['list_authorizers'],
}
const account = { appid: 'wx_a', account_type: 1, nick_name: '公众号甲', head_img: '', auth_status: 1 }
const project = { id: '123', name: '项目甲' }
const token = { id: '7', name: '我的令牌', grants: ['project.read', 'project.edit', 'project.delete'],
  appids: [] as string[], project_ids: [project.id], all: false, version: 2, created_at: '2026-12-20' }
let dispose: () => void

async function open(item: typeof token & { all_appids?: boolean } = token, canManageKeys = true, available: Record<string, string[]> = actions) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal('matchMedia', () => ({ matches: true, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }))
  const style = window.getComputedStyle
  vi.stubGlobal('getComputedStyle', (element: Element) => style(element))
  vi.mocked(api).mockImplementation(async url => url.endsWith('mcp-tokens') ? { items: [item], actions: available } : { items: [project] })
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  dispose = () => { act(() => root.unmount()); host.remove() }
  await act(async () => root.render(<Tokens tid="12" canRead canManageKeys={canManageKeys} accounts={[account]} />))
}

afterEach(() => {
  dispose()
  vi.resetAllMocks()
  vi.unstubAllGlobals()
})

function button(text: string) {
  const match = Array.from(document.querySelectorAll('button')).find(node => node.textContent?.replaceAll(' ', '') === text)
  expect(match, text).toBeDefined()
  return match!
}
const click = (el: HTMLElement) => act(async () => el.click())
const checkbox = (value: string) => document.querySelector<HTMLInputElement>(`input[type=checkbox][value="${value}"]`)!
const modal = () => document.querySelector('[role=dialog]')!

it('新令牌无默认勾选，公众号编辑和导入分别受读取前置权限限制', async () => {
  await open()
  await click(button('签发令牌'))
  expect(modal().querySelector('input:checked')).toBeNull()
  expect(modal().textContent).toContain('未授权任何工具')
  expect(modal().textContent).not.toContain('指定项目')
  await click(checkbox('oa.edit'))
  expect(modal().textContent).toContain('请先勾选「读取平台草稿」')
  expect(modal().textContent).not.toContain('update_platform_article')
  await click(checkbox('oa.read'))
  expect(modal().textContent).toContain('可访问的微信账号')
  expect(modal().textContent).toContain('所选账号共用这枚令牌的功能权限')
  await click(checkbox('oa.create'))
  expect(modal().textContent).not.toContain('import_wechat_draft')
  await click(checkbox('oa.wechat'))
  expect(modal().textContent).toContain('import_wechat_draft')
  expect(modal().textContent).not.toContain('push_platform_draft')
})

it('旧读写令牌保留映射结果，移除删除权限后提交版本且不扩展新权限', async () => {
  await open()
  await click(button('编辑授权'))
  expect(checkbox('project.detail').checked).toBe(false)
  expect(checkbox('project.delete').checked).toBe(true)
  expect(modal().textContent).toContain('项目甲')
  await click(checkbox('project.delete'))
  await click(button('保存'))
  expect(api).toHaveBeenCalledWith('/tenants/12/mcp-tokens/7', { method: 'PUT', body: {
    name: token.name, grants: ['project.read', 'project.edit'], appids: [], all_appids: false, project_ids: ['123'], all: false, version: 2,
  } })
})

it('勾选项目编辑后不得漏选读取权限，公众号权限必须指定账号', async () => {
  await open()
  await click(button('编辑授权'))
  await click(checkbox('project.read'))
  expect(button('保存').disabled).toBe(true)
  await click(checkbox('project.edit'))
  await click(checkbox('project.delete'))
  expect(button('保存').disabled).toBe(false)
  await click(checkbox('oa.read'))
  await click(button('保存'))
  await vi.waitFor(async () => {
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
    expect(modal().textContent).toContain('请至少选择一个微信账号')
  })
  expect(vi.mocked(api).mock.calls.some(([, options]) => options?.method === 'PUT')).toBe(false)
})

it('明确清空全部授权时发送空数组和原版本', async () => {
  await open()
  await click(button('编辑授权'))
  await click(checkbox('project.delete'))
  await click(checkbox('project.edit'))
  await click(checkbox('project.read'))
  await click(button('保存'))
  expect(api).toHaveBeenCalledWith('/tenants/12/mcp-tokens/7', { method: 'PUT', body: {
    name: token.name, grants: [], appids: [], all_appids: false, project_ids: [], all: false, version: 2,
  } })
})

it.each([
  ['project.link', '可访问的微信账号'],
  ['oa.insert', '修改单篇'], ['oa.image', '读取平台草稿'], ['oa.menu_publish', '查看菜单'],
  ['oa.reply_edit', '查看和测试自动回复'], ['oa.publish', '读取微信草稿'], ['oa.mass', '读取微信草稿'],
  ['oa.jobs', '发布记录与已发图文'], ['oa.mass_jobs', '发布记录与已发图文'],
])('授权 %s 显示必要范围或前置条件', async (grant, required) => {
  await open()
  await click(button('编辑授权'))
  await click(checkbox(grant))
  expect(modal().textContent).toContain(required)
  if (grant !== 'project.link') expect(button('保存').disabled).toBe(true)
})

it('多个需要确认的操作只预览一次结果查询工具', async () => {
  await open()
  await click(button('签发令牌'))
  await click(checkbox('mp.commit'))
  await click(checkbox('mp.release'))
  expect(modal().textContent?.match(/get_mcp_operation_result/g)).toHaveLength(1)
})

it('项目筛选必须搭配新统计权限，多个统计域只预览一次同步状态', async () => {
  await open({ ...token, grants: ['mp.read', 'oa.analytics', 'project.read'], appids: [account.appid] })
  await click(button('编辑授权'))
  for (const label of ['小程序数据分析', '公众号数据分析', '广告收益查询', '按项目筛选统计数据']) {
    expect(modal().textContent).toContain(label)
  }
  await click(checkbox('analytics.project_filter'))
  expect(button('保存').disabled).toBe(true)
  expect(modal().textContent).toContain('至少勾选一项统计查询')
  for (const grant of ['mp.analytics', 'oa.workspace_analytics', 'mp.ad_revenue']) {
    await click(checkbox(grant))
    expect(button('保存').disabled).toBe(false)
    await click(checkbox(grant))
    expect(button('保存').disabled).toBe(true)
  }
  await click(checkbox('mp.analytics'))
  await click(checkbox('oa.workspace_analytics'))
  expect(modal().textContent?.match(/get_analytics_sync_status/g)).toHaveLength(1)
  expect(modal().textContent).toContain('get_analytics_report')
  expect(modal().textContent).toContain('get_oa_analytics')
})

it('切换项目筛选和资料读取时保留项目，两项都取消才清空范围', async () => {
  await open({ ...token, grants: ['oa.workspace_analytics', 'analytics.project_filter'], appids: [account.appid] })
  await click(button('编辑授权'))
  expect(modal().textContent).toContain(project.name)
  expect(modal().textContent).not.toContain('list_projects')
  expect(modal().textContent).toContain('不指定项目时')
  await click(checkbox('project.read'))
  expect(modal().textContent).toContain('扩大项目范围也会扩大资料读取范围')
  await click(checkbox('analytics.project_filter'))
  expect(modal().textContent).toContain(project.name)
  await click(checkbox('analytics.project_filter'))
  await click(checkbox('project.read'))
  expect(modal().textContent).toContain(project.name)
  await click(checkbox('analytics.project_filter'))
  expect(modal().textContent).not.toContain(project.name)
  await click(button('保存'))
  expect(api).toHaveBeenCalledWith('/tenants/12/mcp-tokens/7', { method: 'PUT', body: {
    name: token.name, grants: ['oa.workspace_analytics'], appids: [account.appid], all_appids: false, project_ids: [], all: false, version: 2,
  } })
})

it('仅创建项目无需授权读取已有项目', async () => {
  await open()
  await click(button('签发令牌'))
  await click(checkbox('project.create'))
  expect(modal().textContent).toContain('create_project')
  expect(modal().textContent).not.toContain('请先勾选')
  expect(modal().textContent).not.toContain('全部可访问项目')
})


function radio(label: string) {
  const match = Array.from(modal().querySelectorAll('label')).find(node => node.textContent === label)
  expect(match, label).toBeDefined()
  return match!.querySelector<HTMLInputElement>('input[type=radio]')!
}

it('指定微信账号和全部可访问账号可以切换，不改变项目范围', async () => {
  await open({ ...token, grants: ['project.read', 'oa.read'], appids: [account.appid] })
  await click(button('编辑授权'))
  expect(radio('指定微信账号').checked).toBe(true)
  expect(modal().textContent).toContain(account.nick_name)
  await click(radio('全部可访问微信账号（含未来新增）'))
  expect(modal().textContent).not.toContain(account.nick_name)
  expect(modal().textContent).toContain(project.name)
  await click(radio('指定微信账号'))
  expect(modal().textContent).toContain(account.nick_name)
  await click(radio('全部可访问微信账号（含未来新增）'))
  await click(button('保存'))
  expect(api).toHaveBeenCalledWith('/tenants/12/mcp-tokens/7', { method: 'PUT', body: {
    name: token.name, grants: ['project.read', 'oa.read'], all_appids: true, appids: [], all: false, project_ids: [project.id], version: 2,
  } })
})

it('全账号令牌在列表和弹窗回显，改回指定后仍校验必选', async () => {
  await open({ ...token, grants: ['oa.read'], all_appids: true, project_ids: [] })
  expect(document.body.textContent).toContain('全部可访问微信账号')
  await click(button('编辑授权'))
  expect(radio('全部可访问微信账号（含未来新增）').checked).toBe(true)
  await click(radio('指定微信账号'))
  await click(button('保存'))
  await vi.waitFor(() => expect(modal().textContent).toContain('请至少选择一个微信账号'))
  expect(vi.mocked(api).mock.calls.some(([, options]) => options?.method === 'PUT')).toBe(false)
})

it.each(['key.policy', 'key.bind'])('旧令牌不扩权，%s 必须授权查询并指定账号范围', async grant => {
  await open({ ...token, grants: [], project_ids: [] })
  await click(button('编辑授权'))
  for (const code of ['key.read', 'key.policy', 'key.bind']) expect(checkbox(code)?.checked).toBe(false)
  await click(checkbox(grant))
  expect(button('保存').disabled).toBe(true)
  expect(modal().textContent).toContain('请先勾选「查询密钥与策略」')
  await click(checkbox('key.read'))
  expect(button('保存').disabled).toBe(false)
  expect(modal().textContent).toContain('preview_key_change')
  await click(button('保存'))
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 30)) })
  expect(modal().textContent).toContain('请至少选择一个微信账号')
  await click(radio('全部可访问微信账号（含未来新增）'))
  await click(button('保存'))
  expect(api).toHaveBeenCalledWith('/tenants/12/mcp-tokens/7', { method: 'PUT', body: {
    name: token.name, grants: [grant, 'key.read'], all_appids: true, appids: [], all: false, project_ids: [], version: 2,
  } })
})

it.each(['失去管理权', '兼容期'])('%s 不提供新授权，仍可核对及移除原授权', async state => {
  const enabled = state !== '兼容期'
  const available = enabled ? actions : Object.fromEntries(Object.entries(actions).filter(([key]) => !key.startsWith('key.')))
  await open({ ...token, grants: ['key.read'], project_ids: [], appids: [account.appid] }, state !== '失去管理权', available)
  await click(button('编辑授权'))
  expect(checkbox('key.read').checked).toBe(true)
  expect(checkbox('account.read')).not.toBeNull()
  expect(modal().textContent).toContain('请先取消')
  expect(button('保存').disabled).toBe(true)
  expect(checkbox('key.policy')).toBeNull()
  expect(checkbox('key.bind')).toBeNull()
  await click(checkbox('key.read'))
  expect(checkbox('key.read')).toBeNull()
  await click(button('保存'))
  expect(api).toHaveBeenCalledWith('/tenants/12/mcp-tokens/7', { method: 'PUT', body: {
    name: token.name, grants: [], all_appids: false, appids: [], all: false, project_ids: [], version: 2,
  } })
})

const miniAppTools = { ...actions, 'mp.direct': [], 'mp.draft': ['list_mp_drafts', 'import_and_commit_mp_code', 'get_mcp_operation_result'] }

it('草稿依赖上传体验版，免确认不覆盖正式发布', async () => {
  await open(token, true, miniAppTools)
  await click(button('签发令牌'))
  await click(checkbox('mp.draft'))
  expect(modal().textContent).toContain('请先勾选「上传体验版」')
  await click(checkbox('mp.commit'))
  await click(checkbox('mp.direct'))
  expect(modal().textContent).toContain('import_and_commit_mp_code')
  expect(modal().textContent).not.toContain('get_mcp_operation_result')
  await click(checkbox('mp.release'))
  expect(modal().textContent).toContain('get_mcp_operation_result')
})

it('扩大免确认操作范围要先核对账号与共享影响', async () => {
  await open({ ...token, appids: [account.appid], grants: ['mp.commit', 'mp.direct'] }, true, miniAppTools)
  await click(button('编辑授权'))
  await click(checkbox('mp.draft'))
  await click(button('保存'))
  expect(modal().textContent).toContain('共享')
  expect(modal().textContent).toContain(account.appid)
  expect(api).not.toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ method: 'PUT' }))
  await click(button('确认授权'))
  expect(api).toHaveBeenCalledWith('/tenants/12/mcp-tokens/7', expect.objectContaining({ method: 'PUT' }))
})

it('失去开发权限后只能移除既有草稿授权', async () => {
  await open({ ...token, appids: [account.appid], grants: ['mp.commit', 'mp.draft'] })
  await click(button('编辑授权'))
  expect(button('保存').disabled).toBe(true)
  await click(checkbox('mp.draft'))
  expect(checkbox('mp.draft')).toBeNull()
  expect(button('保存').disabled).toBe(false)
})
