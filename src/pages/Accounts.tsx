import { useEffect, useState } from 'react'
import { Alert, Button, Descriptions, Empty, Input, List, Modal, Radio, Select, Space, Table, Tabs, Tag } from 'antd'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api, ApiError, errorText } from '../lib/api'
import { claimAuthorization, type AuthorizationReturn } from '../lib/authorization'
import { authorizerPath, roleLabels, wechatType, workspacePath, type Invitation, type WeChatAccount, type WorkspaceDetail } from '../lib/model'
import { useRequest } from '../lib/useRequest'
import { AccountLabel, AccountStatus, Loading, PageHeading, PanelHeading, RequestError } from '../ui'
import { AccountTools } from './AccountTools'
import { ScanCode } from './ScanCode'

type Kind = '小程序' | '公众号' | '服务号' | '公众号类'
const accountKinds: Kind[] = ['小程序', '公众号', '服务号']

export function AuthorizationDialog({ id, account, onClose, onAuthorized }: {
  id: string; account: WeChatAccount | null; onClose: () => void; onAuthorized: () => void;
}) {
  const [kind, setKind] = useState<Kind>(() => account ? wechatType(account) as Kind : '小程序')
  const [busy, setBusy] = useState(false)
  const [mode, setMode] = useState<'pc' | 'scan'>('pc')
  const [error, setError] = useState('')
  const authType = kind === '小程序' ? 2 : 1
  const start = async () => {
    if (busy) return
    setError('')
    setBusy(true)
    try {
      const redirect = `${window.location.origin}${workspacePath(id)}/authorizers/return`
      const query = new URLSearchParams({ kind: 'pc', auth_type: String(authType), redirect_uri: redirect })
      const { url } = await api<{ url: string }>(`${workspacePath(id)}/auth-url?${query}`)
      window.location.assign(url)
    } catch (cause) { setError(errorText(cause)) } finally { setBusy(false) }
  }

  return <Modal centered title={account ? '重新授权' : '添加微信账号'} open footer={null} onCancel={onClose}>
    <Radio.Group aria-label="微信账号类型" value={kind} disabled={Boolean(account) || busy} optionType="button"
      options={(kind === '公众号类' ? [...accountKinds, kind] : accountKinds).map(value => ({ label: value, value }))}
      onChange={event => { setKind(event.target.value as Kind); setMode('pc') }} />
    <div className="authorization-options">
      <div className="action-row"><div><strong>在电脑上授权</strong><div className="subtle">打开微信授权页，完成后返回此工作空间。</div></div>
        <Button type="primary" loading={busy} onClick={() => void start()}>开始授权</Button></div>
      <div className="action-row"><div><strong>在微信中授权</strong><div className="subtle">用手机微信扫码授权。</div></div>
        <Button disabled={busy} onClick={() => setMode('scan')}>微信扫码</Button></div>
      {mode === 'scan' && <ScanCode key={kind} id={id} authType={authType} onSuccess={onAuthorized} />}
      {kind !== '小程序' && !account && <div className="action-row"><div><strong>创建微信账号</strong><div className="subtle">在微信公众平台创建后回来授权。</div></div>
        <Button href="https://mp.weixin.qq.com/" target="_blank" rel="noopener">打开微信公众平台</Button></div>}
      {error && <Alert type="error" title={error} showIcon />}
    </div>
  </Modal>
}

export function ReturnPage({ id, callback }: { id: string; callback?: AuthorizationReturn }) {
  const [result, setResult] = useState<{ appid?: string; error?: unknown }>()
  useEffect(() => {
    if (!callback || callback.tid !== id) return
    let active = true
    void claimAuthorization(callback).then(
      response => { if (active) setResult(response) },
      error => { if (active) setResult({ error }) },
    )
    return () => { active = false }
  }, [callback, id])
  const list = `${workspacePath(id)}/authorizers`
  const conflict = result?.error instanceof ApiError && result.error.subCode === 40907
  const expired = result?.error instanceof ApiError && result.error.subCode === 40003
  const title = result?.appid ? '微信账号已加入当前工作空间' : conflict ? '这个账号已在其他工作空间'
    : expired ? '授权链接已过期' : result?.error ? '暂时无法确认授权结果' : !callback || callback.tid !== id ? '请查看微信账号确认授权结果' : '正在确认授权'
  return <section className="panel result-panel"><PageHeading title={title} />
    {callback?.tid === id && !result && <Loading />}
    {conflict && <p>如需移到这里，请联系平台。</p>}
    {expired && <p>请返回微信账号重新发起授权。</p>}
    {Boolean(result?.error) && !expired && !conflict && <p>请先检查账号是否已加入，再决定是否重新发起授权。</p>}
    <Link to={list}>返回微信账号</Link>
  </section>
}

type Rows = { items: WeChatAccount[] }
interface Props { workspace: WorkspaceDetail }

export function Accounts({ workspace }: Props) {
  const id = workspace.tenant_id
  const base = workspacePath(id)
  const [data, refresh] = useRequest<Rows>(`${base}/authorizers`)
  const [kind, setKind] = useState('全部')
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('all')
  const [dialog, setDialog] = useState<WeChatAccount | null | undefined>()
  const [notice, setNotice] = useState('')
  const canAuthorize = workspace.permissions.includes('authorizer.authorize')
  const all = data.status === 'success' ? data.data.items : []
  const showFallback = all.some(row => wechatType(row) === '公众号类')
  const rows = all.filter(row => (kind === '全部' || wechatType(row) === kind) &&
    (status === 'all' || row.auth_status === Number(status)) &&
    [row.nick_name, row.appid].some(value => value.toLowerCase().includes(query.trim().toLowerCase())))
  const attention = all.filter(row => row.auth_status !== 1).length
  const actions = (row: WeChatAccount) => <Space><Link to={authorizerPath(id, row.appid)}>查看详情</Link>
    {canAuthorize && row.auth_status !== 1 && <Button type="link" className="plain-action" onClick={() => setDialog(row)}>重新授权</Button>}</Space>

  return <>
    <PageHeading title="微信账号" action={canAuthorize && <Button type="primary" onClick={() => setDialog(null)}>添加账号</Button>} />
    <div className="notice-slot">{notice ? <Alert type="success" title={notice} showIcon /> : attention > 0 &&
      <Alert type="warning" title={`${attention} 个账号需要重新授权`} showIcon action={<Button size="small" type="link" onClick={() => { setKind('全部'); setQuery(''); setStatus('0') }}>只看待处理</Button>} />}</div>
    <section className="table-panel">
      <div className="table-tools">
        <Tabs activeKey={kind} onChange={setKind} items={['全部', ...accountKinds, ...(showFallback ? ['公众号类'] : [])].map(label => ({ key: label, label }))} />
        <Space><Input allowClear aria-label="搜索微信账号" placeholder="名称或 AppID" value={query} onChange={event => setQuery(event.target.value)} />
          <Select aria-label="授权状态" value={status} onChange={setStatus} options={[{ label: '全部状态', value: 'all' }, { label: '已授权', value: '1' }, { label: '需重新授权', value: '0' }]} /></Space>
      </div>
      {data.status === 'error' ? <div className="table-error"><RequestError error={data.error} retry={refresh} /></div> :
        <Table<WeChatAccount> rowKey="appid" size="small" loading={data.status === 'loading'} pagination={rows.length > 20 ? { pageSize: 20 } : false}
          dataSource={rows} locale={{ emptyText: all.length ? '没有符合条件的微信账号' : workspace.role === 'user' ? '你还没有可管理的微信账号。' : '这里还没有微信账号。' }}
          columns={[
            { title: '账号 / AppID', key: 'account', render: (_, row) => <AccountLabel account={row} /> },
            { title: '类型', key: 'type', width: '17%', render: (_, row) => wechatType(row) },
            { title: '授权状态', key: 'status', width: '20%', render: (_, row) => <AccountStatus account={row} /> },
            { title: '操作', key: 'actions', width: 175, render: (_, row) => actions(row) },
          ]} />}
      <div className="table-foot">共 {rows.length} 个账号</div>
    </section>
    {dialog !== undefined && <AuthorizationDialog id={id} account={dialog} onClose={() => setDialog(undefined)}
      onAuthorized={() => { setDialog(undefined); setNotice('微信账号已加入当前工作空间。'); refresh() }} />}
  </>
}

export function Workbench({ workspace }: Props) {
  const base = workspacePath(workspace.tenant_id)
  const owner = workspace.role === 'owner'
  const member = workspace.role === 'user'
  const [accounts, retry] = useRequest<Rows>(`${base}/authorizers`)
  const [outgoing] = useRequest<Invitation[]>(owner && workspace.permissions.includes('member.manage') ? `${base}/invitations` : null)
  const [dialog, setDialog] = useState<WeChatAccount | null | undefined>()
  const canAuthorize = workspace.permissions.includes('authorizer.authorize')
  const rows = accounts.status === 'success' ? accounts.data.items : []
  const failed = rows.filter(row => row.auth_status !== 1)
  const activeMini = rows.find(row => row.account_type === 2 && row.auth_status === 1)
  const pending = outgoing.status === 'success' ? outgoing.data.filter(item => item.status === 0 && Date.parse(item.expires_at) > Date.now()).length : 0
  const visible = owner ? failed : [...failed, ...rows.filter(row => row.auth_status === 1)]

  return <><PageHeading title="工作台" subtitle={<>
    {workspace.name} · {roleLabels[workspace.role]}
    {workspace.identifier && <div>工作空间标识：{workspace.identifier}</div>}
  </>} action={canAuthorize && <Button type="primary" onClick={() => setDialog(null)}>添加账号</Button>} />
    <div className="workbench-grid"><section className="panel">
      <PanelHeading title={owner ? '需要处理' : member ? '我的微信账号' : '微信账号'} action={<Link to={`${base}/authorizers`}>查看全部</Link>} />
      {accounts.status === 'loading' && <Loading />}
      {accounts.status === 'error' && <RequestError error={accounts.error} retry={retry} />}
      {accounts.status === 'success' && <List dataSource={visible.slice(0, 4)} locale={{ emptyText: owner ? rows.length ? '暂时没有需要重新授权的账号。' : '这里还没有微信账号。'
        : member ? '你还没有可管理的微信账号。可以请管理员分配。' : '这里还没有微信账号。' }} renderItem={row => <List.Item actions={[
          <AccountStatus key="status" account={row} />,
          canAuthorize && row.auth_status !== 1 ? <Button key="action" type="link" className="plain-action" onClick={() => setDialog(row)}>重新授权</Button>
            : <Link key="action" to={authorizerPath(workspace.tenant_id, row.appid)}>查看账号</Link>,
        ]}><AccountLabel account={row} /></List.Item>} />}
      {pending > 0 && <div className="action-row"><div><strong>待对方接受的邀请</strong><div className="subtle">有 {pending} 个发出的邀请等待接受。</div></div><Link to={`${base}/team/invitations`}>查看邀请</Link></div>}
    </section><section className="panel">
      <PanelHeading title={owner ? '团队与设置' : member ? '常用操作' : '小程序发布'} />
      {owner ? <><div className="action-row"><div><strong>团队成员</strong><div className="subtle">查看成员和他们的权限。</div></div><Link to={`${base}/team`}>查看团队</Link></div>
        <div className="action-row"><div><strong>工作空间设置</strong><div className="subtle">管理名称、角色和所有权。</div></div><Link to={`${base}/settings`}>打开设置</Link></div></> : <>
        {activeMini ? <div className="action-row"><div><strong>{activeMini.nick_name || '小程序'}</strong><div className="subtle">查看版本和审核进度。</div></div><Link to={`${authorizerPath(workspace.tenant_id, activeMini.appid)}/versions`}>{member ? '查看版本' : '版本与发布'}</Link></div> : <p className="subtle">有可用的小程序后，就能在这里打开版本记录。</p>}
        {member && <div className="action-row"><strong>代码模板</strong><Link to={`${base}/templates`}>查看模板</Link></div>}
      </>}
    </section></div>
    {dialog !== undefined && <AuthorizationDialog id={workspace.tenant_id} account={dialog} onClose={() => setDialog(undefined)} onAuthorized={() => { setDialog(undefined); retry() }} />}
  </>
}

interface Profile extends WeChatAccount { principal_name?: string; alias?: string }

export function AccountDetail({ workspace }: Props) {
  const { appid = '', detail = 'overview' } = useParams()
  const path = authorizerPath(workspace.tenant_id, appid)
  const [profile, retry] = useRequest<Profile>(path)
  const [permissions] = useRequest<{ func_ids: number[] }>(detail === 'permissions' ? `${path}/funcinfo` : null)
  const [expiry, setExpiry] = useState<string>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const navigate = useNavigate()
  if (profile.status === 'loading') return <Loading />
  if (profile.status === 'error') return <RequestError error={profile.error} retry={retry} />
  const row = profile.data
  const items = [{ key: 'overview', label: '账号概览' },
    ...(row.account_type === 2 ? [{ key: 'versions', label: '版本与发布' }, { key: 'audits', label: '审核记录' }, { key: 'domain', label: '域名与隐私' }] : []),
    { key: 'permissions', label: '权限集' }, ...(workspace.permissions.includes('dispatch.manage') ? [{ key: 'dispatch', label: '事件转发' }] : []),
  ]
  const selection = items.some(item => item.key === detail) ? detail : 'overview'
  async function refreshToken() {
    setBusy(true)
    setError('')
    try { setExpiry((await api<{ expires_at: string }>(`${path}/token/refresh`, { method: 'POST' })).expires_at) }
    catch (cause) { setError(errorText(cause)) } finally { setBusy(false) }
  }

  return <>
    <Link to={`${workspacePath(workspace.tenant_id)}/authorizers`}>微信账号</Link>
    <PageHeading title={row.nick_name || row.appid} action={<AccountStatus account={row} />} />
    <Tabs activeKey={selection} items={items} onChange={key => void navigate(key === 'overview' ? path : `${path}/${key}`)} />
    {selection === 'overview' && <section className="panel"><PanelHeading title="账号信息" action={workspace.permissions.includes('token.refresh') && <Button loading={busy} onClick={() => void refreshToken()}>刷新令牌</Button>} />
      {error && <Alert type="error" title={error} showIcon />}
      <Descriptions column={2} items={[
        { key: 'appid', label: 'AppID', children: row.appid }, { key: 'type', label: '类型', children: wechatType(row) },
        { key: 'principal', label: '主体', children: row.principal_name || '—' }, ...(expiry ? [{ key: 'expiry', label: '本次刷新后的到期时间', children: new Date(expiry).toLocaleString('zh-CN') }] : []),
      ]} />
      <RemoveAccount path={path} workspace={workspace} name={row.nick_name || row.appid} />
    </section>}
    {selection === 'permissions' && <section className="panel"><PanelHeading title="微信授予的权限" />
      {permissions.status === 'loading' && <Loading />}
      {permissions.status === 'error' && <RequestError error={permissions.error} />}
      {permissions.status === 'success' && (permissions.data.func_ids.length ? permissions.data.func_ids.map(id => <Tag key={id}>权限 {id}</Tag>) : <Empty description="暂无授权权限" />)}
    </section>}
    {(selection === 'versions' || selection === 'audits' || selection === 'domain' || selection === 'dispatch') &&
      <AccountTools key={`${appid}:${selection}`} workspace={workspace} appid={appid} section={selection} />}
  </>
}

function RemoveAccount({ path, workspace, name }: { path: ReturnType<typeof authorizerPath>; workspace: WorkspaceDetail; name: string }) {
  const [visible, setVisible] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const navigate = useNavigate()
  if (!workspace.permissions.includes('authorizer.unbind')) return null
  async function remove() {
    setBusy(true)
    setError('')
    try {
      await api(`${path}/ownership`, { method: 'DELETE' })
      await navigate(`${workspacePath(workspace.tenant_id)}/authorizers`, { replace: true })
    } catch (cause) { setError(errorText(cause)) } finally { setBusy(false) }
  }
  return <><Button danger onClick={() => setVisible(true)}>移除账号</Button>
    <Modal title="移除微信账号" open={visible} centered onOk={() => void remove()} confirmLoading={busy}
      onCancel={() => { if (!busy) { setError(''); setVisible(false) } }} okText="移除账号" okButtonProps={{ danger: true }} cancelText="取消">
      <p>成员将无法在这里管理「{name}」。账号的成员分配和转发设置也会移除。</p>
      {error && <Alert type="error" title={error} showIcon />}
    </Modal></>
}
