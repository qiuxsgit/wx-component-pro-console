// @vitest-environment jsdom
import { act, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { assignMembers, projectImageBlob, listProjects, listNodes, readNode, projectPath, dropLocation, moveError, saveNode, saveToken, saveProject, type ProjectNode } from '../../lib/projects'
import { renderToStaticMarkup } from 'react-dom/server'
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom'
import { ProjectHeading, ProjectNavigation } from './ProjectNavigation'
import { Projects } from './Projects'
import { PersonalSettings } from '../Profile'
import { Files, Markdown, deleteImpact, uploadFields } from './Files'
import { Tokens } from './Tokens'

const pid = '9007199254740993'
const dir: ProjectNode = { id: '9007199254740994', parent_id: '0', kind: 'dir', name: '需求文档', updated_at: '', version: 1 }
const sub = { ...dir, id: '9007199254740995', parent_id: dir.id, name: '历史' }
const file: ProjectNode = { ...dir, id: '9007199254740996', parent_id: dir.id, kind: 'text', name: '登录改造.md', version: 5 }
const nodes = [dir, sub, file]
const project = { name: '下单前' }

it('根据稳定 ID 生成项目、目录及文件引用', () => {
  expect('@' + projectPath(project, nodes, file.id)).toBe('@下单前/需求文档/登录改造.md')
  expect(projectPath(project, nodes, sub.id)).toBe('下单前/需求文档/历史')
  expect(projectPath(project, nodes)).toBe('下单前')
})

it('禁止拖入子目录、文件或同名目录，允许拖到根目录', () => {
  expect(moveError(nodes, dir, sub.id)).toContain('子目录')
  expect(moveError(nodes, sub, file.id)).toContain('目录')
  expect(moveError([...nodes, { ...file, id: '10', parent_id: '0' }], file, '0')).toContain('同名')
  expect(moveError(nodes, file, '0')).toBe('')
})

function mockApi(...responses: unknown[]) {
  const fetcher = vi.fn(async () => Response.json({ code: 200, data: responses.shift() }))
  vi.stubGlobal('fetch', fetcher)
  return fetcher
}
afterEach(() => vi.unstubAllGlobals())

it('按空间和项目读取资料，搜索关键词作为独立参数编码', async () => {
  const fetcher = mockApi({ items: [project] }, { items: [file] }, { ...file, text: '内容' })
  expect(await listProjects('12')).toEqual([project])
  expect(await listNodes('12', pid, '登录&')).toEqual([file])
  expect(fetcher).toHaveBeenNthCalledWith(2, '/api/v1/tenants/12/projects/' + pid + '/nodes?q=' + encodeURIComponent('登录&'), expect.anything())
  expect((await readNode('12', pid, file.id)).text).toBe('内容')
})

it('移动用原版本和稳定 ID，只提交元数据', async () => {
  const fetcher = mockApi({ id: file.id, version: 6 })
  await saveNode('12', pid, { ...file, parent_id: '0' })
  expect(fetcher).toHaveBeenCalledWith('/api/v1/tenants/12/projects/' + pid + '/nodes/' + file.id, expect.objectContaining({
    method: 'PUT', body: JSON.stringify({ parent_id: '0', name: file.name, kind: 'text', version: 5 }),
  }))
})

it('拖到文件之间按目标 ID 和版本定位，不提交正文', async () => {
  const fetcher = mockApi({ id: file.id, version: 6 })
  const position = { id: '9007199254740997', version: 3, side: 'before' as const }
  await saveNode('12', pid, { ...file, position })
  expect(fetcher).toHaveBeenCalledWith('/api/v1/tenants/12/projects/' + pid + '/nodes/' + file.id, expect.objectContaining({
    method: 'PUT', body: JSON.stringify({ parent_id: dir.id, name: file.name, kind: 'text', version: 5, position }),
  }))
})

it('普通成员修改资料不提交账号和成员分配', async () => {
  const fetcher = mockApi({ id: pid })
  await saveProject('12', 'user', { ...project, appids: ['wx123'], member_ids: ['2'] }, { id: pid, version: 2 })
  expect(fetcher).toHaveBeenCalledWith('/api/v1/tenants/12/projects/' + pid, expect.objectContaining({
    method: 'PUT', body: JSON.stringify({ name: project.name, version: 2 }),
  }))
})

it('令牌限定当前工作空间，单独授权编辑和删除，切到全部时清除指定项目', async () => {
  const fetcher = mockApi({ secret: 'once' }, { id: '3' })
  const fields = { name: 'Codex', grants: ['project.read'], appids: [], all_appids: false, all: false, project_ids: [pid] }
  expect((await saveToken('12', fields)).secret).toBe('once')
  expect(fetcher).toHaveBeenCalledWith('/api/v1/tenants/12/mcp-tokens', expect.objectContaining({
    method: 'POST', body: JSON.stringify(fields),
  }))
  await saveToken('12', { ...fields, grants: ['project.read', 'project.edit'], all: true }, { id: '3', version: 9 })
  expect(fetcher).toHaveBeenCalledWith('/api/v1/tenants/12/mcp-tokens/3', expect.objectContaining({
    method: 'PUT', body: JSON.stringify({ name: 'Codex', grants: ['project.read', 'project.edit'], appids: [], all_appids: false, all: true, project_ids: [], version: 9 }),
  }))
})


const workspace = { tenant_id: '12', name: '工作空间', role: 'user' as const, permissions: ['project.read'], status: 1 }

const sample = { ...project, id: pid, version: 1, icon: '', description: '', creator_id: '2', created_at: '', updated_at: '', appids: ['wx123'] }
const items = ['春', '夏', '秋', '冬'].map((season, i) => ({ ...sample, name: season + '日', id: String(i + 1) }))
function shared(projects = items) {
  return { projects: { status: 'success' as const, data: { items: projects } }, reloadProjects: vi.fn() }
}

it('项目分组按列表顺序显示前三个，深链展开并选中其余项目', () => {
  function nav(count: number, path = '/tenants/12/projects', permissions = workspace.permissions) {
    return renderToStaticMarkup(<MemoryRouter initialEntries={[path]}>
      <ProjectNavigation workspace={{ ...workspace, permissions }} {...shared(items.slice(0, count))} onCreate={vi.fn()} />
    </MemoryRouter>)
  }
  expect(nav(0)).toContain('暂无项目')
  expect(nav(3)).toContain('秋日')
  expect(nav(3)).not.toContain('展开其余')
  expect(nav(4)).toContain('展开其余 1 个项目')
  expect(nav(4)).not.toContain('冬日')
  const selected = nav(4, '/tenants/12/projects/4?tab=profile')
  expect(selected).toContain('冬日')
  expect(selected).toMatch(/<a [^>]*aria-current="page"[^>]*>.*?冬日/)
  const createOnly = nav(4, '/tenants/12/projects', ['project.create'])
  expect(createOnly).toContain('新建项目')
  expect(createOnly).not.toMatch(/全部|春日/)
})

it('项目页使用共享列表并按项目名称筛选', () => {
  const html = renderToStaticMarkup(<MemoryRouter initialEntries={['/tenants/12/projects']}>
    <Routes><Route path="/tenants/:tid/projects" element={<Projects workspace={workspace} {...shared()} accounts={[]} />} /></Routes>
  </MemoryRouter>)
  expect(html).toContain('搜索项目名称')
  expect(html).toContain('共 4 个项目')
  expect(html).toContain('冬日')
})

it('项目列表用有效权限控制创建入口', () => {
  function render(permissions: string[]) {
    return renderToStaticMarkup(<MemoryRouter><Projects workspace={{ ...workspace, permissions }} accounts={[]} {...shared()} /></MemoryRouter>)
  }
  expect(render(['project.read'])).not.toContain('新建项目')
  expect(render(['project.create'])).toContain('新建项目')
})

it('个人设置始终显示本人的 MCP 令牌入口', () => {
  const html = renderToStaticMarkup(<MemoryRouter><PersonalSettings workspace={{ ...workspace, permissions: [] }}
    account={{ account_id: '1', phone: '13800138026', has_password: true }} onNicknameChange={vi.fn()} onReauthenticate={vi.fn()} /></MemoryRouter>)
  expect(html).toContain('MCP 令牌')
  expect(html).toContain('账号与安全')
})

it('Markdown 支持标题、强调，屏蔽脚本、事件和远程图片', () => {
  const html = renderToStaticMarkup(<Markdown text={'# 标题\n\n**正文**\n\n<script>alert(1)</script><img src="https://example.org" onerror="alert(1)">\n\n[点击](javascript:alert(1))'} />)
  expect(html).toContain('<h1>标题</h1>')
  expect(html).toContain('<strong>正文</strong>')
  expect(html).not.toMatch(/<script|onerror|<img|javascript:/)
})

it('目录删除说明覆盖所有下级文件和目录', () => {
  expect(deleteImpact([...nodes, { ...file, id: '99', parent_id: sub.id }], dir)).toContain('1 个子目录和 2 个文件')
})

it('支持粘贴 PNG 与导入 TXT，拒绝未知扩展名', async () => {
  expect(await uploadFields(new File(['png'], '截图.png', { type: 'image/png' }))).toEqual({ name: '截图.png', kind: 'image', image: expect.any(File) })
  expect(await uploadFields(new File(['资料'], '资料.TXT'))).toEqual({ name: '资料.TXT', kind: 'text', text: '资料' })
  await expect(uploadFields(new File(['x'], '文档.pdf'))).rejects.toThrow('JPG')
})


it('仅编辑者有新建、上传入口', () => {
  function render(editable: boolean) {
    return renderToStaticMarkup(<Files project={{ ...project, id: pid, version: 1, icon: '', description: '', creator_id: '2', created_at: '', updated_at: '', appids: [] }}
      tid="12" editable={editable} />)
  }
  expect(render(true)).toContain('type="file"')
  expect(render(false)).not.toContain('type="file"')
})

it('项目权限被收回时本人的令牌管理仍可用', () => {
  const html = renderToStaticMarkup(<Tokens tid="12" canRead={false} />)
  expect(html).toContain('/api/v1/mcp')
  expect(html).toContain('签发令牌')
  expect(html).toContain('还没有查看项目的权限')
})

it('项目资料编辑可清空微信账号，成员分配由独立接口处理', async () => {
  const fetcher = mockApi({ id: pid }, null)
  await saveProject('12', 'admin', { ...project, appids: [], member_ids: ['9'] }, { id: pid, version: 2 })
  expect(fetcher).toHaveBeenCalledWith('/api/v1/tenants/12/projects/' + pid, expect.objectContaining({
    method: 'PUT', body: JSON.stringify({ name: project.name, appids: [], version: 2 }),
  }))
  await assignMembers('12', { id: pid, version: 3 }, [dir.id])
  expect(fetcher).toHaveBeenCalledWith('/api/v1/tenants/12/projects/' + pid + '/members', expect.objectContaining({
    method: 'PUT', body: JSON.stringify({ member_ids: [dir.id], version: 3 }),
  }))
})

it('拒绝将新的文件详情和过时的搜索路径组合为删除目标', async () => {
  const { matchesTree } = await import('../../lib/projects')
  expect(matchesTree(nodes, [file])).toBe(true)
  expect(matchesTree(nodes, [{ ...file, version: 6, name: '新名称.md' }])).toBe(false)
  expect(matchesTree(nodes, [{ ...file, id: '123' }])).toBe(false)
})

async function mount(content: ReactNode, viewport = 1120) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const computedStyle = window.getComputedStyle
  vi.stubGlobal('getComputedStyle', (el: Element) => computedStyle(el))
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
  vi.stubGlobal('ResizeObserver', class {
    constructor(private callback: (entries: { contentRect: { width: number } }[]) => void) {}
    observe(target: Element) {
      if (target.classList.contains('project-files')) this.callback([{ contentRect: { width: viewport - 224 - 48 } }])
    }
    unobserve() {}
    disconnect() {}
  })
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  const render = (node: ReactNode) => act(async () => root.render(node))
  await render(content)
  return { host, render, cleanup: async () => { await act(async () => root.unmount()); host.remove() } }
}

function changeValue(input: HTMLInputElement | HTMLTextAreaElement, value: string) {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')!.set!.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

it('资料树单独滚动，目录保留完整名称，搜索文件单列父路径并重置滚动', async () => {
  const folder = { ...dir, name: '小程序宣传截图' }
  const documents = ['00 宣传截图选用指南.md', '02 按日期查看收支明细.png', '05 月预算与每天可花金额.png',
    '06 MonthlyReport-超长中英文混排文件名-2026-12-18-预算与实际开支汇总.png']
    .map((name, index) => ({ ...file, name, kind: index ? 'image' : 'text', id: String(index + 1) }))
  const tree = { items: [folder, ...documents] }
  mockApi(tree, tree, { items: documents })
  const { host, cleanup } = await mount(<Files project={sample} tid="12" editable />)
  try {
    const viewport = host.querySelector<HTMLElement>('[aria-label="项目资料目录"]')!
    expect(viewport?.tabIndex).toBe(0)
    expect(viewport.querySelector('input')).toBeNull()
    expect(viewport.querySelector('[role=tree]')).toBeTruthy()
    await act(async () => viewport.querySelectorAll<HTMLElement>('.ant-tree-switcher')[1].click())
    for (const doc of documents) expect(viewport.textContent).toContain(doc.name)
    viewport.scrollLeft = 66
    const input = host.querySelector<HTMLInputElement>('input[placeholder="搜索文件名和正文"]')!
    await act(async () => changeValue(input, '截图'))
    await act(async () => { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })) })
    const matches = host.querySelector<HTMLElement>('[aria-label="项目资料目录"]')!
    expect(matches.scrollLeft).toBe(0)
    expect(matches.querySelector('.project-match small')?.textContent).toBe('下单前/小程序宣传截图')
    expect(matches.querySelector('.project-match')?.textContent).toContain(documents[0].name)
  } finally { await cleanup() }
})

it.each([[1120, 320, 444], [1440, 340, 620], [1920, 340, 620]])('%i px 资料库默认宽度不超过 340px，支持按键调宽和双击复位', async (viewport, initial, maximum) => {
  mockApi({ items: [] })
  const { host, cleanup } = await mount(<Files project={sample} tid="12" editable={false} />, viewport)
  try {
    const divider = host.querySelector<HTMLElement>('[role=separator]')!
    expect(divider?.tabIndex).toBe(0)
    const width = () => Number(divider.getAttribute('aria-valuenow'))
    expect(width()).toBe(initial)
    expect(Number(divider.getAttribute('aria-valuemax'))).toBe(maximum)
    await act(async () => { divider.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })) })
    expect(width()).toBe(initial + 16)
    await act(async () => { divider.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })) })
    expect(width()).toBe(initial)
  } finally { await cleanup() }
})

const profile = { project_id: pid, version: 7, positioning: '随手记账', target_users: '', core_features: '', selling_points: '', brand_tone: '', precautions: '' }

function profilePage(edit = true, reloadProjects = vi.fn()) {
  const list = [sample, { ...sample, name: '另一个项目', id: '20' }]
  const permissions = edit ? ['project.read', 'project.edit'] : ['project.read']
  return <MemoryRouter initialEntries={['/tenants/12/projects/' + pid + '?tab=profile']}>
    <Link to="/tenants/12/projects/20?tab=profile" id="next">下一项</Link>
    <Routes><Route path="/tenants/:tid/projects/:pid" element={<Projects workspace={{ ...workspace, permissions }}
      accounts={[]} {...shared(list)} reloadProjects={reloadProjects} />} /></Routes>
  </MemoryRouter>
}

function dialogButton(name: string) {
  return Array.from(document.querySelectorAll<HTMLButtonElement>('[role=dialog] button')).find(b => b.textContent?.replace(/\s/g, '') === name)!
}

function mockProfile(...results: object[]) {
  const fetcher = vi.fn(async (url: string) => Response.json(url.endsWith('/nodes') ? { code: 200, data: { items: [] } } : results.shift()))
  vi.stubGlobal('fetch', fetcher)
  return fetcher
}

it('直达项目档案仅按字符串项目 ID 读取档案，六项只读', async () => {
  const fetcher = mockProfile({ code: 200, data: profile })
  const { host, cleanup } = await mount(profilePage(false))
  try {
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(fetcher).toHaveBeenCalledWith('/api/v1/tenants/12/projects/' + pid + '/profile', expect.anything())
    expect(host.querySelectorAll('.project-profile-grid > section')).toHaveLength(6)
    expect(host.querySelector('.page-heading')).toBeNull()
    expect(host.textContent).toContain('已填写 1 / 6')
    expect(host.textContent).toContain('随手记账')
    expect(host.textContent).not.toContain('编辑档案')
    expect(host.querySelector('[aria-label="编辑产品定位"]')).toBeNull()
  } finally { await cleanup() }
})

it('编辑档案可取消，提交只含变更字段，清空后刷新列表和档案', async () => {
  const fetcher = mockProfile({ code: 200, data: profile }, { code: 200, data: { project_id: pid, version: 8 } },
    { code: 200, data: { ...profile, positioning: '', version: 8 } })
  const reload = vi.fn()
  const { host, cleanup } = await mount(profilePage(true, reload))
  try {
    const open = host.querySelector<HTMLButtonElement>('[aria-label="编辑产品定位"]')!
    expect(open).toBeTruthy()
    await act(async () => open.click())
    const first = () => document.querySelector<HTMLTextAreaElement>('textarea#positioning')!
    expect(dialogButton('保存档案').disabled).toBe(true)
    await act(async () => changeValue(first(), '旧草稿'))
    await act(async () => dialogButton('取消').click())
    expect(host.textContent).toContain('随手记账')
    await act(async () => open.click())
    expect(first().value).toBe('随手记账')
    await act(async () => changeValue(first(), ''))
    await act(async () => dialogButton('保存档案').click())
    expect(fetcher).toHaveBeenNthCalledWith(2, '/api/v1/tenants/12/projects/' + pid + '/profile', expect.objectContaining({
      method: 'PUT', body: JSON.stringify({ version: 7, positioning: '' }),
    }))
    expect(reload).toHaveBeenCalledOnce()
    expect(host.textContent).toContain('填写档案')
  } finally { await cleanup() }
})

it('项目档案按码点计数，版本冲突保留输入，切换项目清除草稿', async () => {
  const fetcher = mockProfile({ code: 200, data: profile }, { code: 409, message: '版本过期' },
    { code: 200, data: { ...profile, project_id: '20', positioning: '新项目资料' } })
  const { host, cleanup } = await mount(profilePage())
  try {
    const button = host.querySelector<HTMLButtonElement>('[aria-label="编辑品牌调性"]')
    expect(button).toBeTruthy()
    await act(async () => button!.click())
    const field = document.querySelector<HTMLTextAreaElement>('textarea#brand_tone')!
    await act(async () => changeValue(field, '🍃'.repeat(4001)))
    await act(async () => dialogButton('保存档案').click())
    await vi.waitFor(async () => {
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
      expect(document.querySelector('#brand_tone_help')?.textContent).toContain('最多 4000 个字符')
    })
    expect(fetcher).toHaveBeenCalledTimes(1)
    const draft = '🍃'.repeat(4000)
    await act(async () => changeValue(field, draft))
    await act(async () => dialogButton('保存档案').click())
    expect(field.value).toBe(draft)
    expect(document.body.textContent).toContain('重新读取')
    expect(dialogButton('保存档案').disabled).toBe(true)
    await act(async () => host.querySelector<HTMLElement>('#next')!.click())
    expect(document.querySelector('[role=dialog]')).toBeNull()
    expect(host.textContent).toContain('新项目资料')
    expect(host.textContent).not.toContain('随手记账')
  } finally { await cleanup() }
})

it('档案冲突后手动重新读取，保留草稿并列出同字段最新内容，确认后用新版本提交', async () => {
  const latest = { ...profile, version: 8, positioning: '最新定位', precautions: '最新注意事项' }
  const fetcher = mockProfile({ code: 200, data: profile }, { code: 409 }, { code: 200, data: latest },
    { code: 200, data: { project_id: pid, version: 9 } }, { code: 200, data: { ...latest, version: 9, positioning: '我的修改' } })
  const { host, cleanup } = await mount(profilePage())
  try {
    const button = host.querySelector<HTMLButtonElement>('[aria-label="编辑产品定位"]')!
    await act(async () => button.click())
    const field = document.querySelector<HTMLTextAreaElement>('textarea#positioning')!
    await act(async () => changeValue(field, '我的修改'))
    await act(async () => dialogButton('保存档案').click())
    await act(async () => dialogButton('重新读取').click())
    expect(field.value).toBe('我的修改')
    expect(document.querySelector('[role=dialog]')?.textContent).toContain('最新定位')
    expect(document.querySelector<HTMLTextAreaElement>('textarea#precautions')!.value).toBe('最新注意事项')
    await act(async () => dialogButton('保存档案').click())
    expect(fetcher).toHaveBeenNthCalledWith(4, '/api/v1/tenants/12/projects/' + pid + '/profile', expect.objectContaining({
      method: 'PUT', body: JSON.stringify({ version: 8, positioning: '我的修改' }),
    }))
    expect(host.textContent).toContain('我的修改')
    expect(document.activeElement === button).toBe(true)
  } finally { await cleanup() }
})

it('新建资料后刷新共享项目列表和最近更新时间', async () => {
  const onSaved = vi.fn()
  mockApi({ items: [] }, { id: dir.id }, { items: [dir] })
  const { host, cleanup } = await mount(<Files project={sample} tid="12" editable onSaved={onSaved} />)
  try {
    await act(async () => Array.from(host.querySelectorAll('button')).find(b => b.textContent === '新建目录')!.click())
    await act(async () => changeValue(document.querySelector<HTMLInputElement>('[role=dialog] input')!, dir.name))
    await act(async () => dialogButton('保存').click())
    expect(onSaved).toHaveBeenCalledTimes(1)
  } finally { await cleanup() }
})

it('文件前后插入沿用目标的父目录，拖到目录本身则移入该目录', () => {
  expect(dropLocation(file, -1)).toEqual({ parent_id: dir.id, position: { id: file.id, version: file.version, side: 'before' } })
  expect(dropLocation(file, 1)?.position?.side).toBe('after')
  expect(dropLocation(dir, 0)).toEqual({ parent_id: dir.id })
  expect(dropLocation(undefined, 0)).toEqual({ parent_id: '0' })
  expect(dropLocation(undefined, 1)).toBeNull()
  expect(dropLocation(file, 0)).toBeNull()
})

it('顶栏显示项目身份、更新时间和可访问的关联账号链接', () => {
  const page = renderToStaticMarkup(<MemoryRouter><ProjectHeading tid="12"
    project={{ ...sample, updated_at: '2026-12-18T11:40:35Z' }}
    accounts={[{ appid: 'wx123', nick_name: '关联账号', head_img: '', account_type: 2, auth_status: 1 }]} />
  </MemoryRouter>)
  expect(page).toContain('下单前')
  expect(page).toContain('更新于')
  expect(page).toContain('href="/tenants/12/authorizers/wx123"')
  expect(page).toContain('关联账号')
})

it('直连过期后重新取址，拒绝版本变化，并通过浏览器读取原图', async () => {
  const node = { ...file, kind: 'image' as const, name: '图.png', image_url: 'https://preview.test/redirect', fetch_url: 'https://file.test/old' }
  const fetcher = vi.fn().mockResolvedValueOnce(new Response(null, { status: 403 }))
    .mockResolvedValueOnce(Response.json({ code: 200, data: { ...node, version: 6 } }))
    .mockResolvedValueOnce(new Response(null, { status: 403 }))
    .mockResolvedValueOnce(Response.json({ code: 200, data: { ...node, fetch_url: 'https://file.test/new' } }))
    .mockResolvedValueOnce(new Response('png', { headers: { 'Content-Type': 'image/png' } }))
  vi.stubGlobal('fetch', fetcher)
  await expect(projectImageBlob('12', pid, node)).rejects.toThrow('已变更')
  const blob = await projectImageBlob('12', pid, node)
  expect(blob.size).toBe(3)
  expect(fetcher).toHaveBeenCalledWith(`/api/v1/tenants/12/projects/${pid}/nodes/${node.id}`, expect.anything())
  expect(fetcher).toHaveBeenLastCalledWith('https://file.test/new', expect.objectContaining({ credentials: 'omit', redirect: 'error' }))
})

it('项目下载优先使用详情签名，不重复请求节点', async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(new Response('png', { headers: { 'Content-Type': 'image/png' } }))
  vi.stubGlobal('fetch', fetcher)
  const node = { ...file, kind: 'image' as const, fetch_url: 'https://file.test/direct' }
  await projectImageBlob('12', pid, node)
  expect(fetcher).toHaveBeenCalledTimes(1)
  expect(fetcher).toHaveBeenCalledWith(node.fetch_url, expect.objectContaining({ credentials: 'omit', redirect: 'error' }))
})

it.each([{ grants: ['oa.read', 'oa.edit'] }, { grants: ['account.read'] }, { grants: ['mp.read'] }, { grants: [] }])(
  '移除项目权限后只保留授权相关账号，空授权显式发送空数组 $grants', async ({ grants }) => {
  const fetcher = mockApi({ id: '3' })
  await saveToken('12', { name: '助理', grants, appids: ['wx_a'], all: true, project_ids: [pid] }, { id: '3', version: 7 })
  expect(fetcher).toHaveBeenCalledWith('/api/v1/tenants/12/mcp-tokens/3', expect.objectContaining({
    method: 'PUT', body: JSON.stringify({ name: '助理', grants, appids: grants.length ? ['wx_a'] : [], all_appids: false, all: false, project_ids: [], version: 7 }),
  }))
})

it.each([
  { grants: ['mp.analytics', 'analytics.project_filter'], all: false, ids: [pid] },
  { grants: ['mp.ad_revenue', 'analytics.project_filter'], all: true, ids: [] },
  { grants: ['oa.workspace_analytics', 'analytics.project_filter', 'project.read'], all: false, ids: [pid] },
  { grants: ['oa.workspace_analytics', 'project.read'], all: false, ids: [pid] },
  { grants: ['mp.analytics'], all: false, ids: [] },
])('统计查询授权 $grants 按项目筛选与资料读取共用项目范围', async ({ grants, all, ids }) => {
  const fetcher = mockApi({ id: '3' })
  await saveToken('12', { name: '统计', grants, appids: ['wx_a'], all, project_ids: [pid] })
  expect(fetcher).toHaveBeenCalledWith('/api/v1/tenants/12/mcp-tokens', expect.objectContaining({
    body: JSON.stringify({ name: '统计', grants, appids: ['wx_a'], all_appids: false, all, project_ids: ids }),
  }))
})

it('个人令牌深链直接进入令牌页签', () => {
  const html = renderToStaticMarkup(<MemoryRouter initialEntries={['/tenants/12/settings/profile?tab=tokens']}>
    <PersonalSettings workspace={workspace} account={{ account_id: '1', phone: '13800138026', has_password: true }}
      onNicknameChange={vi.fn()} onReauthenticate={vi.fn()} /></MemoryRouter>)
  expect(html).toContain('签发令牌')
})

it.each(['account.refresh', 'mp.commit', 'project.link', 'oa.menu_publish'])('保留 %s 对应的微信账号范围', async grant => {
  const fetcher = mockApi({ id: '4' })
  await saveToken('12', { name: '工具', grants: [grant], appids: ['wx_a'], project_ids: [], all: false })
  expect(fetcher).toHaveBeenCalledWith('/api/v1/tenants/12/mcp-tokens', expect.objectContaining({
    method: 'POST', body: JSON.stringify({ name: '工具', grants: [grant], appids: ['wx_a'], all_appids: false, all: false, project_ids: [] }),
  }))
})


it('签发全账号令牌时清除指定账号，移除相关操作后清除全账号标记', async () => {
  const fetcher = mockApi({ secret: 'once' }, { id: '3' })
  const fields = { name: '测试', grants: ['account.read'], all_appids: true, appids: ['wx_old'], all: false, project_ids: [] }
  await saveToken('12', fields)
  await saveToken('12', { ...fields, grants: [] }, { id: '3', version: 1 })
  expect(fetcher).toHaveBeenNthCalledWith(1, '/api/v1/tenants/12/mcp-tokens', expect.objectContaining({
    body: JSON.stringify({ name: '测试', grants: fields.grants, appids: [], all_appids: true, all: false, project_ids: [] }),
  }))
  expect(fetcher).toHaveBeenNthCalledWith(2, '/api/v1/tenants/12/mcp-tokens/3', expect.objectContaining({
    body: JSON.stringify({ name: '测试', grants: [], appids: [], all_appids: false, all: false, project_ids: [], version: 1 }),
  }))
})
