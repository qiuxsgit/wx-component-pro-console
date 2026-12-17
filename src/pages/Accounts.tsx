import { useCallback, useEffect, useRef, useState } from 'react'
import { AppstoreAddOutlined, CustomerServiceOutlined, DesktopOutlined, ExportOutlined, FileTextOutlined, ScanOutlined } from '@ant-design/icons'
import { Alert, Button, Empty, List, Modal, Space, Tabs, Typography } from 'antd'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api, ApiError, errorText } from '../lib/api'
import { authorizationType, claimAuthorization, notifyAuthorized, syncWeChatProfile, watchAuthorization, type AuthorizationReturn } from '../lib/authorization'
import { registrationPagePath } from '../lib/miniProgramRegistration'
import { authorizerPath, roleLabels, wechatType, workspaceHome, workspacePath, type Invitation, type WeChatAccount, type WeChatAccountKind, type WorkspaceDetail } from '../lib/model'
import { permissionName } from '../lib/permissionNames'
import { useRequest } from '../lib/useRequest'
import { AccountLabel, AccountStatus, Loading, PageHeading, PanelHeading, RequestError } from '../ui'
import { AccountTools, useAutoRelease } from './AccountTools'
import { MPCategories } from './MPCategories'
import { LegacyMPSettingsNotice, PrivacySettings } from './MPSettings'
import { ScanCode } from './ScanCode'
import { AutoReply } from './AutoReply'
import { MenuPage } from './officialMenu/MenuPage'
import { OfficialContentPage } from './officialContent/ContentPage'

const authorizationCards = [
  { kind: '小程序', Icon: AppstoreAddOutlined },
  { kind: '公众号', Icon: FileTextOutlined },
  { kind: '服务号', Icon: CustomerServiceOutlined },
] as const

export function AuthorizationDialog({ workspace, account, onClose }: {
  workspace: WorkspaceDetail; account: WeChatAccount | null; onClose: () => void
}) {
  const id = workspace.tenant_id
  const navigate = useNavigate()
  const [open, setOpen] = useState(true)
  const [pendingKind, setPendingKind] = useState<WeChatAccountKind>()
  const [scanKind, setScanKind] = useState<WeChatAccountKind>()
  const [error, setError] = useState('')
  const pending = useRef<{ controller: AbortController; tab: Window }>(undefined)
  const accountKind = account ? wechatType(account) : undefined
  const adding = !account && !scanKind

  const cancelPending = useCallback(() => {
    pending.current?.controller.abort()
    pending.current?.tab.close()
    pending.current = undefined
  }, [])
  useEffect(() => cancelPending, [cancelPending])

  function close() {
    cancelPending()
    setOpen(false)
  }
  function viewAccount(appid: string) {
    close()
    void navigate(authorizerPath(id, appid))
  }

  async function start(kind: WeChatAccountKind) {
    if (pending.current) return
    setError('')
    const tab = window.open('', '_blank')
    if (!tab) {
      setError('浏览器阻止了新标签页。请允许弹出窗口后重试。')
      return
    }
    tab.opener = null
    const controller = new AbortController()
    pending.current = { controller, tab }
    setPendingKind(kind)
    try {
      const redirect = `${window.location.origin}${workspacePath(id)}/authorizers/return`
      const query = new URLSearchParams({ kind: 'pc', auth_type: String(authorizationType(kind)), redirect_uri: redirect })
      const { url } = await api<{ url: string }>(`${workspacePath(id)}/auth-url?${query}`, { signal: controller.signal })
      if (controller.signal.aborted) return
      if (tab.closed) {
        setError('授权标签页已关闭，请重试。')
        return
      }
      tab.location.replace(url)
      pending.current = undefined
      close()
    } catch (cause) {
      if (!controller.signal.aborted) {
        tab.close()
        setError(errorText(cause))
      }
    } finally {
      if (!controller.signal.aborted) {
        pending.current = undefined
        setPendingKind(undefined)
      }
    }
  }

  function computerButton(kind: WeChatAccountKind) {
    return <Button type="primary" icon={<DesktopOutlined aria-hidden />} aria-label={`${kind} · 电脑授权`}
      loading={pendingKind === kind} disabled={pendingKind !== undefined && pendingKind !== kind}
      onClick={() => void start(kind)}>电脑授权</Button>
  }

  function scanButton(kind: WeChatAccountKind) {
    return <Button icon={<ScanOutlined aria-hidden />} aria-label={`${kind} · 微信扫码`}
      disabled={pendingKind !== undefined} onClick={() => setScanKind(kind)}>微信扫码</Button>
  }

  return <Modal centered width={adding ? 840 : 470} className={adding ? 'authorization-add-modal' : undefined}
    title={scanKind ? '微信扫码授权' : account ? '重新授权' : '添加微信账号'}
    open={open} onCancel={close} afterClose={onClose} mask={{ closable: false }} focusable={{ focusTriggerAfterClose: true }}
    footer={scanKind ? null : <div className="authorization-footer">
      {adding && <a href="https://mp.weixin.qq.com/" target="_blank" rel="noopener noreferrer">前往微信公众平台创建账号 <ExportOutlined aria-hidden /></a>}
      <Button onClick={close}>关闭</Button>
    </div>}>
    {scanKind ? <>
      <p className="authorization-workspace subtle">当前工作空间「{workspace.name}」</p>
      <ScanCode id={id} authType={authorizationType(scanKind)} open={open}
        onSuccess={appid => notifyAuthorized(id, appid)} onClose={close} onReturn={viewAccount} />
    </> : <>
      {account && accountKind ? <>
        <p className="subtle">{account.nick_name || account.appid} · {accountKind}</p>
        <div className="authorization-options">
          <div className="authorization-option"><div><strong>在电脑上授权</strong><p className="subtle">在新标签页打开微信授权页。</p></div>{computerButton(accountKind)}</div>
          <div className="authorization-option"><div><strong>在微信中授权</strong><p className="subtle">用手机微信扫码授权。</p></div>{scanButton(accountKind)}</div>
        </div>
      </> : <>
        <p className="subtle">授权后，账号将加入「{workspace.name}」。</p>
        <div className="authorization-cards">
          {authorizationCards.map(({ kind, Icon }) => <section className="authorization-card" key={kind} aria-label={kind}>
            <div className="authorization-card-heading"><span className="authorization-card-icon"><Icon aria-hidden /></span><h3>{kind}</h3></div>
            <div className="authorization-card-actions">{computerButton(kind)}{scanButton(kind)}</div>
          </section>)}
        </div>
        <section className="registration-entry">
          <div><h3>复用公众号主体</h3><p className="subtle">使用当前工作空间符合条件的公众号或服务号注册。</p></div>
          <Button disabled={pendingKind !== undefined} onClick={() => {
            close()
            void navigate(registrationPagePath(id))
          }}>注册小程序</Button>
        </section>
      </>}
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
      response => { if (active) setResult(response) },
      error => { if (active) setResult({ error }) },
    )
    return () => { active = false }
  }, [callback, id])
  const conflict = result?.error instanceof ApiError && result.error.subCode === 40907
  const expired = result?.error instanceof ApiError && result.error.subCode === 40003
  const title = result?.appid ? '微信账号已加入当前工作空间' : conflict ? '这个账号已在其他工作空间'
    : expired ? '授权链接已过期' : result?.error ? '暂时无法确认授权结果' : !callback || callback.tid !== id ? '请在侧栏查看微信账号' : '正在确认授权'
  return <section className="panel result-panel"><PageHeading title={title} />
    {callback?.tid === id && !result && <Loading />}
    {conflict && <p>如需移到这里，请联系平台。</p>}
    {expired && <p>请在当前工作空间重新发起授权。</p>}
    {Boolean(result?.error) && !expired && !conflict && <p>请先检查账号是否已加入，再决定是否重新发起授权。</p>}
    {result?.appid ? <Link to={authorizerPath(id, result.appid)}>查看账号</Link> : <Link to={workspaceHome(id)}>返回工作台</Link>}
  </section>
}

type Rows = { items: WeChatAccount[] }
interface Props { workspace: WorkspaceDetail }

export function useWeChatAccounts(id: string | null) {
  const [data, refresh] = useRequest<Rows>(id === null ? null : `${workspacePath(id)}/authorizers`, { keepData: true })
  useEffect(() => {
    if (id === null) return
    return watchAuthorization(id, refresh)
  }, [id, refresh])
  return [data, refresh] as const
}

export function Workbench({ workspace, accounts, retry, onAuthorize }: Props & {
  accounts: ReturnType<typeof useWeChatAccounts>[0]; retry: () => void; onAuthorize: (account: WeChatAccount | null) => void
}) {
  const base = workspacePath(workspace.tenant_id)
  const owner = workspace.role === 'owner'
  const member = workspace.role === 'user'
  const [outgoing] = useRequest<Invitation[]>(owner && workspace.permissions.includes('member.manage') ? `${base}/invitations` : null)
  const canAuthorize = workspace.permissions.includes('authorizer.authorize')
  const rows = accounts.status === 'success' ? accounts.data.items : []
  const failed = rows.filter(row => row.auth_status !== 1)
  const activeMini = rows.find(row => row.account_type === 2 && row.auth_status === 1)
  const pending = outgoing.status === 'success' ? outgoing.data.filter(item => item.status === 0 && Date.parse(item.expires_at) > Date.now()).length : 0
  const visible = owner ? failed : [...failed, ...rows.filter(row => row.auth_status === 1)]

  return <><div className="page-heading">
    <div className="subtle">{roleLabels[workspace.role]}{workspace.identifier && <> · {workspace.identifier}</>}</div>
    {canAuthorize && <Button type="primary" onClick={() => onAuthorize(null)}>添加账号</Button>}
  </div>
    <div className="workbench-grid"><section className="panel">
      <PanelHeading title={owner ? '需要处理' : member ? '我的微信账号' : '微信账号'} />
      {accounts.status === 'loading' && <Loading />}
      {accounts.status === 'error' && <RequestError error={accounts.error} retry={retry} />}
      {accounts.status === 'success' && <List dataSource={visible.slice(0, 4)} locale={{ emptyText: owner ? rows.length ? '暂时没有需要重新授权的账号。' : '这里还没有微信账号。'
        : member ? '你还没有可管理的微信账号。可以请管理员分配。' : '这里还没有微信账号。' }} renderItem={row => <List.Item actions={[
          <AccountStatus key="status" account={row} />,
          canAuthorize && row.auth_status !== 1 ? <Button key="action" type="link" className="plain-action" onClick={() => onAuthorize(row)}>重新授权</Button>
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
  </>
}

interface AccountProfile extends WeChatAccount { principal_name?: string; alias?: string }

export function useWeChatAccount(tid: string, appid?: string) {
  const [profile, retry] = useRequest<AccountProfile>(appid ? authorizerPath(tid, appid) : null, { keepData: true })
  useEffect(() => {
    if (!appid) return
    return watchAuthorization(tid, updated => { if (updated === appid) retry() })
  }, [tid, appid, retry])
  return [profile, retry] as const
}

export function AccountDetail({ workspace, profileRequest, onReauthorize, onRemoved }: Props & {
  profileRequest: ReturnType<typeof useWeChatAccount>
  onReauthorize: (account: WeChatAccount) => void; onRemoved: () => void
}) {
  const { appid = '', detail = 'overview' } = useParams()
  const path = authorizerPath(workspace.tenant_id, appid)
  const autoRelease = useAutoRelease(path)
  const [profile, retry] = profileRequest
  const showPermissions = detail === 'permissions'
  const [permissions, refreshPermissions] = useRequest<{ func_ids: number[] }>(showPermissions ? `${path}/funcinfo` : null, { keepData: true })
  const [expiry, setExpiry] = useState<string>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const navigate = useNavigate()
  useEffect(() => {
    if (!showPermissions) return
    return watchAuthorization(workspace.tenant_id, updated => { if (updated === appid) refreshPermissions() })
  }, [workspace.tenant_id, appid, showPermissions, refreshPermissions])
  if (profile.status === 'loading') return <Loading />
  if (profile.status === 'error') return <RequestError error={profile.error} retry={retry} />
  const row = profile.data
  const name = row.nick_name || row.appid
  const canAuthorize = workspace.permissions.includes('authorizer.authorize')
  const canRefresh = workspace.permissions.includes('token.refresh')
  const canRemove = workspace.permissions.includes('authorizer.unbind')
  const items = [{ key: 'overview', label: '账号概览' },
    ...(row.account_type === 1 ? [{ key: 'content', label: '内容管理' }, { key: 'menu', label: '自定义菜单' }, { key: 'auto-reply', label: '自动回复' }] : []),
    ...(row.account_type === 2 ? [
      { key: 'versions', label: '版本与发布' }, { key: 'audits', label: '审核记录' }, { key: 'categories', label: '服务类目' }, { key: 'privacy', label: '隐私' },
    ] : []),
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
      {row.account_type === 2 && detail === 'domain' && <LegacyMPSettingsNotice />}
      {row.auth_status !== 1 && <Alert className="account-detail-notice" type="warning" showIcon
        title={canAuthorize ? '此账号的微信授权已失效。' : '此账号的微信授权已失效，请联系管理员重新授权。'}
        action={canAuthorize && <Button size="small" onClick={() => onReauthorize(row)}>重新授权</Button>} />}
      <section className="panel">
        <PanelHeading title="账号信息" action={canAuthorize && row.auth_status === 1 &&
          <SyncProfile tid={workspace.tenant_id} appid={appid} />} />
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
          <RemoveAccount path={path} name={name} onRemoved={onRemoved} /></div>}
        {canRefresh && <div className="account-action-feedback" role="status">{error && <span className="account-action-error">{error}</span>}</div>}
      </section>}
    </>}
    {selection === 'auto-reply' && <AutoReply key={path} workspace={workspace} account={row} />}
    {selection === 'menu' && <MenuPage key={path} workspace={workspace} account={row} onReauthorize={() => onReauthorize(row)} />}
    {selection === 'content' && <OfficialContentPage workspace={workspace} account={row} onReauthorize={() => onReauthorize(row)} />}
    {selection === 'categories' && (row.auth_status !== 1
      ? <Alert type="warning" showIcon title="此小程序的授权已失效，请重新授权后管理服务类目。"
          action={canAuthorize && <Button onClick={() => onReauthorize(row)}>重新授权</Button>} />
      : <MPCategories key={path} path={path} canManage={workspace.role === 'owner' || workspace.permissions.includes('mp.category.manage')} />)}
    {selection === 'privacy' && <PrivacySettings path={path} />}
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
      <AccountTools key={`${appid}:${selection}`} workspace={workspace} appid={appid} section={selection} autoRelease={autoRelease} />}
  </>

  return <div className="account-detail">
    <Tabs activeKey={selection} items={items.map(item => ({ ...item, children: item.key === selection ? content : undefined }))}
      onChange={key => void navigate(key === 'overview' ? path : `${path}/${key}`)} />
  </div>
}

function SyncProfile({ tid, appid }: { tid: string; appid: string }) {
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ text: string; error?: boolean }>()
  async function sync() {
    setBusy(true)
    setResult(undefined)
    try {
      await syncWeChatProfile(tid, appid)
      setResult({ text: '微信资料已同步。' })
    } catch (cause) {
      setResult({ text: errorText(cause), error: true })
    } finally {
      setBusy(false)
    }
  }
  return <Space>
    <span role="status" className={result?.error ? 'account-action-error' : 'subtle'}>
      {result?.text ?? '从微信更新名称、头像和权限集。'}
    </span>
    <Button loading={busy} onClick={() => void sync()}>同步微信资料</Button>
  </Space>
}

function RemoveAccount({ path, name, onRemoved }: { path: ReturnType<typeof authorizerPath>; name: string; onRemoved: () => void }) {
  const [visible, setVisible] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function remove() {
    setBusy(true)
    setError('')
    try {
      await api(`${path}/ownership`, { method: 'DELETE' })
      onRemoved()
    } catch (cause) { setError(errorText(cause)) } finally { setBusy(false) }
  }
  return <><Button danger onClick={() => setVisible(true)}>移除账号</Button>
    <Modal title="移除微信账号" open={visible} centered onOk={() => void remove()} confirmLoading={busy}
      onCancel={() => { if (!busy) { setError(''); setVisible(false) } }} okText="移除账号" okButtonProps={{ danger: true }} cancelText="取消">
      <p>成员将无法在这里管理「{name}」。账号的成员分配和转发设置也会移除。</p>
      {error && <Alert type="error" title={error} showIcon />}
    </Modal></>
}
