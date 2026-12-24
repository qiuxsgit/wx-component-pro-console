import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { expect, it, vi } from 'vitest'
import { Workbench } from './Workbench'

const { requests } = vi.hoisted(() => ({ requests: vi.fn() }))
vi.mock('../lib/useRequest', () => ({
  useRequest: (path: string | null) => {
    if (path) requests(path)
    return [{ status: 'error', error: new Error('暂不可用') }, vi.fn()]
  },
}))

function home(permissions: string[], owner = false) {
  requests.mockClear()
  const items = Array.from({length: 6}, (_, i) => ({
    appid: 'wx' + i, nick_name: '账号' + i, account_type: i === 0 ? 1 : 2, head_img: '', auth_status: i === 2 ? 0 : 1,
  }))
  return renderToStaticMarkup(<MemoryRouter><Workbench
    workspace={{tenant_id:'8', name:'空间', role:owner ? 'owner' : 'user', status:1, permissions}}
    account={{nickname:'阿林',account_id:'9',phone:'',has_password:true}}
    accounts={{status:'success', data:{items}}} retry={vi.fn()} onAuthorize={vi.fn()}
    projects={{status:'success',data:{items:[]}}} reloadProjects={vi.fn()} onCreate={vi.fn()}
    /></MemoryRouter>)
}

it('成员可查看账号但不会越权请求待邀成员或日志', () => {
  const page = home([])
  expect(requests).not.toHaveBeenCalled()
  expect(page).toContain('阿林')
  expect(page).toContain('展开其余')
  expect(page).not.toContain('新建项目')
  expect(page).not.toContain('新建图文')
  expect(page).not.toContain('最近操作')
  expect(page).not.toContain('/wx2/versions')
})

it('日志和邀请加载失败不影响其余快捷入口', () => {
  const page = home(['oplog.view','member.manage','oa.content.manage','authorizer.authorize'], true)
  expect(requests).toHaveBeenCalledWith('/tenants/8/invitations')
  expect(requests).toHaveBeenCalledWith(expect.stringContaining('limit=4&offset=0'))
  for (const label of ['新建项目','新建图文','邀请成员','添加账号','最近操作','/oa-entry?tid=8&amp;appid=wx0&amp;page=content%2Fdrafts','/wx1/versions']) expect(page).toContain(label)
})

it('首页内容管理保留当前工作台标签', () => {
  expect(home([])).toMatch(/<a (?=[^>]*href="\/oa-entry\?[^"]+page=content%2Fdrafts")(?=[^>]*target="_blank")(?=[^>]*rel="noopener)[^>]*>/)
})
