import { useCallback, useEffect, useId, useState } from 'react'
import { ArrowLeftOutlined, HomeOutlined } from '@ant-design/icons'
import { Alert, Avatar, Button, Empty, Input, List, Modal, Radio, Select, Space, Table, Tabs, Typography } from 'antd'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { api, ApiError, errorText } from '../lib/api'
import { claimAuthorization, type AuthorizationReturn } from '../lib/authorization'
import { authorizerPath, roleLabels, wechatType, workspacePath, type Invitation, type WeChatAccount, type WorkspaceDetail } from '../lib/model'
import { permissionName } from '../lib/permissionNames'
import { useRequest } from '../lib/useRequest'
import { AccountLabel, AccountStatus, Loading, PageHeading, PanelHeading, RequestError } from '../ui'
import { AccountTools } from './AccountTools'
import { LegacyMPSettingsNotice } from './MPSettings'
import { ScanCode } from './ScanCode'

type Kind = '小程序' | '公众号' | '服务号' | '公众号类'
const accountKinds: Kind[] = ['小程序', '公众号', '服务号']
const authorizationChannel = (id: string) => new BroadcastChannel(`wechat-authorization:${id}`)
const authorizedNotice = '微信账号已加入当前工作空间。'

function AuthorizationDialog({ workspace, account, onClose, onAuthorized }: {
  workspace: WorkspaceDetail; account: WeChatAccount | null; onClose: () => void; onAuthorized: () => void
}) {
  const id = workspace.tenant_id
  const list = `${workspacePath(id)}/authorizers`
  const typeLabel = useId()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const [kind, setKind] = useState<Kind>(() => account ? wechatType(account) as Kind : '小程序')
  const [open, setOpen] = useState(true)
  const [busy, setBusy] = useState(false)
  const [scanning, setScanning] = useState(false)
  const [error, setError] = useState('')
  const authType = kind === '小程序' ? 2 : 1
  const close = () => setOpen(false)
  function returnToAccounts() {
    close()
    if (pathname !== list) void navigate(list, { state: { authorized: true } })
  }
  const start = async () => {
    if (busy) return
    setError('')
    const tab = window.open('', '_blank')
    if (!tab) {
      setError('浏览器阻止了新标签页。请允许弹出窗口后重试。')
      return
    }
    tab.opener = null
    setBusy(true)
    try {
      const redirect = `${window.location.origin}${list}/return`
      const query = new URLSearchParams({ kind: 'pc', auth_type: String(authType), redirect_uri: redirect })
      const { url } = await api<{ url: string }>(`${workspacePath(id)}/auth-url?${query}`)
      if (!tab.closed) {
        tab.location.replace(url)
        close()
      }
    } catch (cause) {
      tab.close()
      setError(errorText(cause))
    } finally {
      setBusy(false)
    }
  }

  return <Modal centered width={535} title={scanning ? '微信扫码授权' : account ? '重新授权' : '添加微信账号'}
    open={open} onCancel={close} afterClose={onClose} mask={{ closable: false }}
    footer={scanning ? null : <Button onClick={close}>关闭</Button>}>
    <div className="authorization-workspace"><HomeOutlined /><strong>{workspace.name}</strong></div>
    {scanning ? <ScanCode id={id} authType={authType} open={open} onSuccess={onAuthorized} onClose={close} onReturn={returnToAccounts} /> : <>
      <div className="authorization-kind">
        <div id={typeLabel} className="authorization-kind-label">微信账号类型</div>
        <Radio.Group aria-labelledby={typeLabel} value={kind} disabled={Boolean(account) || busy} optionType="button"
          options={(kind === '公众号类' ? [kind] : accountKinds).map(value => ({ label: value, value }))}
          onChange={event => { setKind(event.target.value as Kind); setError('') }} />
      </div>
      <div className="authorization-options">
        <div className="authorization-option"><div><strong>在电脑上授权</strong><p className="subtle">在新标签页打开微信授权页，完成后加入当前工作空间。</p></div>
          <Button type="primary" loading={busy} onClick={() => void start()}>开始授权</Button></div>
        <div className="authorization-option"><div><strong>在微信中授权</strong><p className="subtle">用手机微信扫码授权。</p></div>
          <Button type="primary" disabled={busy} onClick={() => setScanning(true)}>微信扫码</Button></div>
        {kind !== '小程序' && !account && <div className="authorization-option"><div><strong>在微信公众平台创建账号</strong><p className="subtle">创建后回到这里授权。</p></div>
          <Button href="https://mp.weixin.qq.com/" target="_blank" rel="noopener noreferrer">打开微信公众平台</Button></div>}
      </div>
      <div className="authorization-feedback" aria-live="polite">{error && <Alert type="error" title={error} showIcon />}</div>
    </>}
  </Modal>
}

export function ReturnPage({ id, callback }: { id: string; callback?: AuthorizationReturn }) {
  const [result, setResult] = useState<{ appid?: string; error?: unknown }>()
  useEffect(() => {
    if (!callback || callback.tid !== id) return
    let active = true
    void claimAuthorization(callback).then(
      response => {
        if (!active) return
        setResult(response)
        const channel = authorizationChannel(id)
        channel.postMessage('authorized')
        channel.close()
      },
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
    <Link to={list} state={{ authorized: Boolean(result?.appid) }}>返回微信账号</Link>
  </section>
}

type Rows = { items: WeChatAccount[] }
interface Props { workspace: WorkspaceDetail }

function useWeChatAccounts(id: string) {
  const [data, refresh] = useRequest<Rows>(`${workspacePath(id)}/authorizers`)
  useEffect(() => {
    const channel = authorizationChannel(id)
    channel.onmessage = refresh
    return () => channel.close()
  }, [id, refresh])
  return [data, refresh] as const
}

export function Accounts({ workspace }: Props) {
  const id = workspace.tenant_id
  const [data, refresh] = useWeChatAccounts(id)
  const location = useLocation()
  const [kind, setKind] = useState('全部')
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('all')
  const [dialog, setDialog] = useState<WeChatAccount | null | undefined>()
  const [notice, setNotice] = useState(() => location.state?.authorized ? authorizedNotice : '')
  const onAuthorized = useCallback(() => {
    setNotice(authorizedNotice)
    refresh()
  }, [refresh])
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
    <div className="notice-slot" aria-live="polite">{notice ? <Alert type="success" title={notice} showIcon /> : attention > 0 &&
      <Alert type="warning" title={`${attention} 个账号需要重新授权`} showIcon action={<Button size="small" type="link" onClick={() => { setKind('全部'); setQuery(''); setStatus('0') }}>只看待处理</Button>} />}</div>
    <section className="table-panel">
      <div className="table-tools">
        <Tabs activeKey={kind} onChange={setKind} items={['全部', ...accountKinds, ...(showFallback ? ['公众号类'] : [])].map(label => ({ key: label, label }))} />
        <Space><Input allowClear aria-label="搜索微信账号" placeholder="名称或 AppID" value={query} onChange={event => setQuery(event.target.value)} />
          <Select aria-label="授权状态" value={status} onChange={setStatus} options={[{ label: '全部状态', value: 'all' }, { label: '已授权', value: '1' }, { label: '需重新授权', value: '0' }]} />
          {canAuthorize && <Button type="primary" onClick={() => setDialog(null)}>添加账号</Button>}</Space>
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
    {dialog !== undefined && <AuthorizationDialog workspace={workspace} account={dialog}
      onClose={() => setDialog(undefined)} onAuthorized={onAuthorized} />}
  </>
}

export function Workbench({ workspace }: Props) {
  const base = workspacePath(workspace.tenant_id)
  const owner = workspace.role === 'owner'
  const member = workspace.role === 'user'
  const [accounts, retry] = useWeChatAccounts(workspace.tenant_id)
  const [outgoing] = useRequest<Invitation[]>(owner && workspace.permissions.includes('member.manage') ? `${base}/invitations` : null)
  const [dialog, setDialog] = useState<WeChatAccount | null | undefined>()
  const canAuthorize = workspace.permissions.includes('authorizer.authorize')
  const rows = accounts.status === 'success' ? accounts.data.items : []
  const failed = rows.filter(row => row.auth_status !== 1)
  const activeMini = rows.find(row => row.account_type === 2 && row.auth_status === 1)
  const pending = outgoing.status === 'success' ? outgoing.data.filter(item => item.status === 0 && Date.parse(item.expires_at) > Date.now()).length : 0
  const visible = owner ? failed : [...failed, ...rows.filter(row => row.auth_status === 1)]

  return <><div className="page-heading">
    <div className="subtle">{roleLabels[workspace.role]}{workspace.identifier && <> · {workspace.identifier}</>}</div>
    {canAuthorize && <Button type="primary" onClick={() => setDialog(null)}>添加账号</Button>}
  </div>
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
    {dialog !== undefined && <AuthorizationDialog workspace={workspace} account={dialog}
      onClose={() => setDialog(undefined)} onAuthorized={retry} />}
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
  const name = row.nick_name || row.appid
  const accountsPath = `${workspacePath(workspace.tenant_id)}/authorizers`
  const canRefresh = workspace.permissions.includes('token.refresh')
  const canRemove = workspace.permissions.includes('authorizer.unbind')
  const items = [{ key: 'overview', label: '账号概览' },
    ...(row.account_type === 2 ? [{ key: 'versions', label: '版本与发布' }, { key: 'audits', label: '审核记录' }] : []),
    { key: 'permissions', label: '权限集' }, ...(workspace.permissions.includes('dispatch.manage') ? [{ key: 'dispatch', label: '事件转发' }] : []),
  ]
  const selection = items.some(item => item.key === detail) ? detail : 'overview'
  async function refreshToken() {
    setBusy(true)
    setError('')
    try { setExpiry((await api<{ expires_at: string }>(`${path}/token/refresh`, { method: 'POST' })).expires_at) }
    catch (cause) { setError(errorText(cause)) } finally { setBusy(false) }
  }

  const content = <>
    {selection === 'overview' && <>
      {row.account_type === 2 && (detail === 'domain' || detail === 'privacy') && <LegacyMPSettingsNotice />}
      {row.auth_status !== 1 && <Alert className="account-detail-notice" type="warning" showIcon
        title="微信授权已失效，请返回微信账号列表重新授权。" />}
      <section className="panel">
        <PanelHeading title="账号信息" />
        <dl className="account-detail-fields">
          <div><dt>主体名称</dt><dd>{row.principal_name || '—'}</dd></div>
          <div><dt>AppID</dt><dd><Typography.Text className="account-detail-mono" copyable={{ text: row.appid }}>{row.appid}</Typography.Text></dd></div>
          <div><dt>账号类型</dt><dd>{wechatType(row)}</dd></div>
        </dl>
      </section>
      {(canRefresh || canRemove) && <section className="panel">
        <PanelHeading title="授权管理" />
        {canRefresh && <div className="action-row"><div><h3>刷新令牌</h3><p className="subtle" role="status">
          {expiry ? <>本次刷新后到期时间 <span className="account-detail-mono">{new Date(expiry).toLocaleString('zh-CN')}</span></>
            : '从微信获取新令牌，完成后显示到期时间。'}
        </p></div><Button loading={busy} onClick={() => void refreshToken()}>刷新令牌</Button></div>}
        {canRemove && <div className="action-row"><div><h3>移除账号</h3><p className="subtle">成员将无法在此工作空间管理这个微信账号。</p></div>
          <RemoveAccount path={path} workspace={workspace} name={name} /></div>}
        {canRefresh && <div className="account-action-feedback" role="status">{error && <span className="account-action-error">{error}</span>}</div>}
      </section>}
    </>}
    {selection === 'permissions' && <section className="panel"><PanelHeading title="已授权给服务商的权限集" />
      {permissions.status === 'loading' && <Loading />}
      {permissions.status === 'error' && <RequestError error={permissions.error} />}
      {permissions.status === 'success' && (permissions.data.func_ids.length ? <ul className="account-permissions" role="list">
        {permissions.data.func_ids.map(id => <li key={id}>
          <span className="account-permission-id">{`ID ${id}`}</span>
          <span>{permissionName(id, row.account_type) ?? '名称暂未收录'}</span>
        </li>)}
      </ul> : <Empty description="暂无已授权的权限集" />)}
    </section>}
    {(selection === 'versions' || selection === 'audits' || selection === 'dispatch') &&
      <AccountTools key={`${appid}:${selection}`} workspace={workspace} appid={appid} section={selection} />}
  </>

  return <div className="account-detail">
    <header className="account-detail-header">
      <Link className="account-detail-back" to={accountsPath}><ArrowLeftOutlined aria-hidden />返回微信账号</Link>
      <div className="account-detail-identity">
        <Avatar className="account-detail-avatar" shape="square" size={44} src={row.head_img || undefined} aria-hidden>
          {Array.from(name)[0]}
        </Avatar>
        <div className="account-detail-identity-text">
          <div className="account-detail-title"><h1>{name}</h1><AccountStatus account={row} /></div>
          <div className="account-detail-meta subtle"><span>{wechatType(row)}</span><span aria-hidden>·</span>
            <Typography.Text className="account-detail-mono" copyable={{ text: row.appid }}>{row.appid}</Typography.Text></div>
        </div>
      </div>
    </header>
    <Tabs activeKey={selection} items={items.map(item => ({ ...item, children: item.key === selection ? content : undefined }))}
      onChange={key => void navigate(key === 'overview' ? path : `${path}/${key}`)} />
  </div>
}

function RemoveAccount({ path, workspace, name }: { path: ReturnType<typeof authorizerPath>; workspace: WorkspaceDetail; name: string }) {
  const [visible, setVisible] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const navigate = useNavigate()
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
