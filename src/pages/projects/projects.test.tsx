// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { assignMembers, listProjects, listNodes, readNode, projectPath, moveError, saveNode, saveToken, saveProject, type ProjectNode } from '../../lib/projects'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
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

it('普通成员修改资料不提交账号和成员分配', async () => {
  const fetcher = mockApi({ id: pid })
  await saveProject('12', 'user', { ...project, appids: ['wx123'], member_ids: ['2'] }, { id: pid, version: 2 })
  expect(fetcher).toHaveBeenCalledWith('/api/v1/tenants/12/projects/' + pid, expect.objectContaining({
    method: 'PUT', body: JSON.stringify({ name: project.name, version: 2 }),
  }))
})

it('令牌限定本人当前空间，指定项目只读，切到全部读写时清除项目列表', async () => {
  const fetcher = mockApi({ secret: 'once' }, { id: '3' })
  const fields = { name: 'Codex', write: false, all: false, project_ids: [pid] }
  expect((await saveToken('12', fields)).secret).toBe('once')
  expect(fetcher).toHaveBeenCalledWith('/api/v1/tenants/12/mcp-tokens', expect.objectContaining({
    method: 'POST', body: JSON.stringify(fields),
  }))
  await saveToken('12', { ...fields, write: true, all: true }, { id: '3', version: 9 })
  expect(fetcher).toHaveBeenCalledWith('/api/v1/tenants/12/mcp-tokens/3', expect.objectContaining({
    method: 'PUT', body: JSON.stringify({ name: 'Codex', write: true, all: true, project_ids: [], version: 9 }),
  }))
})


const workspace = { tenant_id: '12', name: '工作空间', role: 'user' as const, permissions: ['project.read'], status: 1 }

it('项目列表用有效权限控制创建入口', () => {
  function render(permissions: string[]) {
    return renderToStaticMarkup(<MemoryRouter><Projects workspace={{ ...workspace, permissions }} accounts={[]} /></MemoryRouter>)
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
  expect(await uploadFields(new File(['png'], '截图.png', { type: 'image/png' }))).toEqual({ name: '截图.png', kind: 'image', image: 'cG5n' })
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
