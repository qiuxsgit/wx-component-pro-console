import { CalendarOutlined, EditOutlined, ExportOutlined, FolderAddOutlined, MailOutlined, PlusCircleOutlined, RightOutlined, SafetyOutlined, UserAddOutlined } from '@ant-design/icons'
import { Avatar, Button, Empty, Modal, Segmented } from 'antd'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { authorizerPath, wechatType, workspacePath, type Account, type Invitation, type WeChatAccount, type WorkspaceDetail } from '../lib/model'
import { oaEntryPath } from '../lib/oaEntry'
import type { ProjectsResult } from '../lib/projects'
import { useRequest } from '../lib/useRequest'
import { AccountLabel, AccountStatus, Loading, RequestError } from '../ui'
import type { useWeChatAccounts } from './Accounts'
import { OperationLogs } from './Records'
import { TeamDialog } from './Team'
import { ProjectIcon } from './projects/ProjectIcon'
import './workbench.css'

interface Props {
  workspace: WorkspaceDetail
  account: Account
  accounts: ReturnType<typeof useWeChatAccounts>[0]
  retry: () => void
  onAuthorize: (account: WeChatAccount | null) => void
  projects: ProjectsResult
  reloadProjects: () => void
  onCreate: () => void
}

function Greeting({ account }: { account: Account }) {
  const today = new Date()
  const hour = today.getHours()
  const greeting = hour < 6 ? '夜深了' : hour < 12 ? '上午好' : hour < 14 ? '中午好' : hour < 18 ? '下午好' : '晚上好'
  return <div className="work-greeting">
    <h1>{greeting}{account.nickname && `，${account.nickname}`}</h1>
    <span><CalendarOutlined /> {today.toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' })}</span>
  </div>
}

export function Workbench({ workspace, account, accounts, retry, onAuthorize, projects, reloadProjects, onCreate }: Props) {
  const tid = workspace.tenant_id
  const base = workspacePath(tid)
  const can = (key: string) => workspace.permissions.includes(key)
  const owner = workspace.role === 'owner'
  const invite = owner || can('member.manage')
  const showInvites = owner && can('member.manage')
  const [outgoing, reloadInvites] = useRequest<Invitation[]>(showInvites ? `${base}/invitations` : null)
  const [dialog, setDialog] = useState<'invite' | 'draft'>()
  const [filter, setFilter] = useState('全部')
  const [all, setAll] = useState(false)
  const [notice, setNotice] = useState('')
  const rows = accounts.status === 'success' ? accounts.data.items : []
  const writers = rows.filter(row => row.account_type === 1 && row.auth_status === 1)
  const failed = rows.filter(row => row.auth_status !== 1)
  const pending = outgoing.status === 'success' ? outgoing.data.filter(i => i.status === 0 && Date.parse(i.expires_at) > Date.now()).length : 0
  const types = ['全部', ...new Set(rows.map(wechatType))]
  const current = types.includes(filter) ? filter : '全部'
  const visible = current === '全部' ? rows : rows.filter(a => wechatType(a) === current)
  const canAuthorize = can('authorizer.authorize')
  const showProjects = owner || can('project.read')
  const showLogs = can('oplog.view')
  const recent = projects.status === 'success' ? projects.data.items.slice(0, 3) : []

  return <div className="workbench">
    <div className="work-start">
      <Greeting account={account} />
      {can('oa.content.manage') && writers.length > 0 && <button onClick={() => setDialog('draft')}><EditOutlined />新建图文</button>}
      {canAuthorize && <button onClick={() => onAuthorize(null)}><PlusCircleOutlined />添加账号</button>}
      {(owner || can('project.create')) && <button onClick={onCreate}><FolderAddOutlined />新建项目</button>}
      {invite && <button onClick={() => setDialog('invite')}><UserAddOutlined />邀请成员</button>}
    </div>
    <div className="workbench-grid">
      <section>
        <div className="work-section-title"><h2>微信账号 <small>{visible.length}</small></h2>
          {types.length > 1 && <Segmented options={types} value={current} onChange={v => { setFilter(v); setAll(false) }} />}
        </div>
        {accounts.status === 'loading' ? <Loading /> : accounts.status === 'error' ? <RequestError error={accounts.error} retry={retry} /> :
          !rows.length ? <Empty description={canAuthorize ? '这里还没有微信账号。' : '暂无可用账号，请联系管理员分配。'} /> :
          visible.slice(0, all ? undefined : 5).map(row => {
            const url = authorizerPath(tid, row.appid)
            return <div key={row.appid} className="work-account">
              <Link to={url}><Avatar shape="square" size={32} src={row.head_img || undefined}>{Array.from(row.nick_name || '微')[0]}</Avatar>
                <AccountLabel account={row} /></Link>
              <span className="subtle">{wechatType(row)}</span><AccountStatus account={row} />
              <div className="work-actions">
                {row.auth_status === 1 ? row.account_type === 2 ? <Link to={`${url}/versions`}>版本与发布</Link> :
                  row.account_type === 1 && <a href={oaEntryPath({ tid, appid: row.appid, page: 'content/drafts' })} target="_blank" rel="noopener">内容管理 <ExportOutlined aria-hidden /></a> :
                  canAuthorize && <Button size="small" type="link" onClick={() => onAuthorize(row)}>重新授权</Button>}
                <Link to={url}>概览</Link>
              </div>
            </div>
          })}
        {visible.length > 5 && <Button type="link" aria-expanded={all} onClick={() => setAll(!all)}>{all ? '收起' : `展开其余 ${visible.length - 5} 个账号`}</Button>}
      </section>
      <div className="work-side">
        <section><div className="work-section-title"><h2>需要关注 <small>{failed.length + Number(pending > 0)}</small></h2></div>
          <div className="work-side-list">
            {failed.map(row => <Link key={row.appid} to={authorizerPath(tid, row.appid)}>
              <SafetyOutlined /><strong>{row.nick_name || row.appid}</strong><span>需重新授权</span>
            </Link>)}
            {showInvites && outgoing.status === 'error' && <RequestError error={outgoing.error} retry={reloadInvites} />}
            {pending > 0 && <Link to={`${base}/team/invitations`}><MailOutlined />发出的邀请<span>{pending} 人待接受</span></Link>}
            {showInvites && outgoing.status === 'loading' ? <Loading /> :
              !failed.length && !pending && accounts.status === 'success' && (!showInvites || outgoing.status === 'success') &&
              <div className="subtle">暂无需要处理的事项</div>}
            {accounts.status === 'loading' && <Loading />}
            {accounts.status === 'error' && <div className="subtle">账号状态暂不可用</div>}
            {notice && <div className="subtle" role="status">{notice}</div>}
          </div>
        </section>
        {showProjects && <section>
          <div className="work-section-title"><h2>最近更新的项目</h2><Link to={`${base}/projects`}>全部 <RightOutlined /></Link></div>
          <div className="work-side-list">
            {projects.status === 'loading' ? <Loading /> : projects.status === 'error' ? <RequestError error={projects.error} retry={reloadProjects} /> :
              recent.length ? recent.map(p => <Link key={p.id} to={`${base}/projects/${p.id}`}>
                <ProjectIcon tid={tid} project={p} /><strong>{p.name}</strong>
                <time dateTime={p.updated_at}>{new Date(p.updated_at).toLocaleString('zh-CN', {month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})}</time>
              </Link>) : <div className="subtle">暂无可访问的项目</div>}
          </div>
        </section>}
      </div>
    </div>
    {showLogs && <section className="recent-logs">
      <div className="work-section-title"><h2>最近操作</h2><Link to={`${base}/oplog`}>全部日志 <RightOutlined /></Link></div>
      <OperationLogs workspace={workspace} recent />
    </section>}
    {dialog === 'invite' && invite && <TeamDialog action={{ kind: 'invite' }} owner={owner} path={base} close={() => setDialog(undefined)}
      done={() => { setDialog(undefined); reloadInvites(); setNotice('邀请已发送，等待对方接受。') }} />}
    {dialog === 'draft' && <Modal centered open title="选择发文账号" footer={null} onCancel={() => setDialog(undefined)}>
      {writers.map(row => <a className="draft-account" key={row.appid} href={oaEntryPath({ tid, appid: row.appid, page: 'editor' })}
        target="_blank" rel="noopener" onClick={() => setDialog(undefined)}><AccountLabel account={row} /><RightOutlined /></a>)}
    </Modal>}
  </div>
}
