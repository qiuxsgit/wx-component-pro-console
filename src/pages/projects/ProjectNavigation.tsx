import { DownOutlined, PlusOutlined, RightOutlined } from '@ant-design/icons'
import { Button, Popover } from 'antd'
import { useState } from 'react'
import { Link, NavLink, useMatch } from 'react-router-dom'
import { authorizerPath, type WeChatAccount, type WorkspaceDetail } from '../../lib/model'
import { projectsPath, type Project, type ProjectsResult } from '../../lib/projects'
import { ProjectIcon } from './ProjectIcon'

export function ProjectHeading({ tid, project, accounts }: { tid: string; project: Project; accounts: WeChatAccount[] }) {
  const links = project.appids.map(id => {
    const account = accounts.find(a => a.appid === id)
    return account ? <Link key={id} to={authorizerPath(tid, id)} title={id}>{account.nick_name || id}</Link> : <span key={id}>{id}</span>
  })
  return <div className="wechat-account-heading project-heading">
    <ProjectIcon tid={tid} project={project} />
    <div className="wechat-account-heading-text">
      <div className="wechat-account-heading-title"><h1 title={project.name}>{project.name}</h1></div>
      <div className="wechat-account-heading-id">
        关联微信账号 <span className="project-account">{links[0] ?? '—'}</span>
        {links.length > 1 && <Popover trigger="click" content={<div className="project-account-list">{links}</div>}>
          <button type="button" aria-label="查看全部关联账号">+{links.length - 1}</button>
        </Popover>}
        <span aria-hidden>·</span><time dateTime={project.updated_at}>更新于 {new Date(project.updated_at).toLocaleString()}</time>
      </div>
    </div>
  </div>
}

export function ProjectNavigation({ workspace, projects, reloadProjects, onCreate }: {
  workspace: WorkspaceDetail; projects: ProjectsResult; reloadProjects: () => void; onCreate: () => void
}) {
  const tid = workspace.tenant_id
  const path = projectsPath(tid)
  const canRead = workspace.role === 'owner' || workspace.permissions.includes('project.read')
  const canCreate = workspace.role === 'owner' || workspace.permissions.includes('project.create')
  const pid = useMatch('/tenants/:tid/projects/:pid')?.params.pid
  const [open, setOpen] = useState(true)
  const [expanded, setExpanded] = useState<{ pid?: string; all: boolean }>()
  if (!canRead && !canCreate) return null
  const items = projects.status === 'success' ? projects.data.items : []
  const all = expanded && expanded.pid === pid ? expanded.all : items.findIndex(item => item.id === pid) >= 3

  return <section className="project-nav" aria-label="项目">
    <div className="project-nav-heading">
      {canRead ? <>
        <Button type="text" size="small" aria-expanded={open} onClick={() => setOpen(!open)}
          icon={open ? <DownOutlined /> : <RightOutlined />}>项目{projects.status === 'success' && <span>{items.length}</span>}</Button>
        <NavLink end to={path} aria-label="全部项目">全部</NavLink>
      </> : <span>项目</span>}
      {canCreate && <Button type="text" size="small" aria-label="新建项目" title="新建项目" icon={<PlusOutlined />} onClick={onCreate} />}
    </div>
    {canRead && open && (projects.status === 'error' ?
      <div className="account-nav-state">项目加载失败 <Button type="link" size="small" onClick={reloadProjects}>重试</Button></div> :
      projects.status === 'loading' ? <div className="account-nav-state">正在加载项目…</div> :
      !items.length ? <div className="account-nav-state">暂无项目</div> : <>
        {(all ? items : items.slice(0, 3)).map(item =>
          <NavLink key={item.id} className="project-nav-link" to={path + '/' + item.id} title={item.name}>
            <ProjectIcon tid={tid} project={item} size={22} /><span>{item.name}</span>
          </NavLink>)}
        {items.length > 3 && <button className="account-nav-more" aria-expanded={all} onClick={() => setExpanded({ pid, all: !all })}>
          <DownOutlined />{all ? '收起更多项目' : `展开其余 ${items.length - 3} 个项目`}
        </button>}
      </>)}
  </section>
}
