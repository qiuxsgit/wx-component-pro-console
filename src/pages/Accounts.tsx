import { MPFiling } from './MPFiling'
import { useCallback, useEffect, useRef, useState } from 'react'
import { AppstoreAddOutlined, CustomerServiceOutlined, DesktopOutlined, ExportOutlined, FileTextOutlined, ScanOutlined } from '@ant-design/icons'
import { Alert, Button, Empty, Modal, Space, Tabs, Typography } from 'antd'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api, ApiError, errorText } from '../lib/api'
import { authorizationType, claimAuthorization, notifyAuthorized, syncWeChatProfile, watchAuthorization, type AuthorizationReturn } from '../lib/authorization'
import { registrationPagePath } from '../lib/miniProgramRegistration'
import { authorizerPath, canManageAccounts, wechatType, workspaceHome, workspacePath, type WeChatAccount, type WeChatAccountKind, type WorkspaceDetail } from '../lib/model'
import { checkedTime, openAccountsPath, relationship, useOpenAccounts } from '../lib/openAccounts'
import { permissionName } from '../lib/permissionNames'
import { oaConfigHint, oaEntryPath } from '../lib/oaEntry'
import { useRequest } from '../lib/useRequest'
import { Loading, PageHeading, PanelHeading, RequestError } from '../ui'
import { AccountTools, useAutoRelease } from './AccountTools'
import { MPSubscribe } from './MPSubscribe'
import { MPUsers } from './MPUsers'
import { MPProfile } from './MPProfile'
import { MPCategories } from './MPCategories'
import { LegacyMPSettingsNotice, PrivacySettings } from './MPSettings'
import { ScanCode } from './ScanCode'

const authorizationCards = [
  { kind: '小程序', Icon: AppstoreAddOutlined },
  { kind: '公众号', Icon: FileTextOutlined },
  { kind: '服务号', Icon: CustomerServiceOutlined },
] as const

export function AuthorizationDialog({ workspace, account, registration, onClose }: {
  workspace: WorkspaceDetail; account: WeChatAccount | null; registration?: { id: string; appid: string }; onClose: () => void
}) {
  const id = workspace.tenant_id
  const navigate = useNavigate()
  const [open, setOpen] = useState(true)
  const [pendingKind, setPendingKind] = useState<WeChatAccountKind>()
  const [scanKind, setScanKind] = useState<WeChatAccountKind>()
  const [error, setError] = useState('')
  const pending = useRef<{ controller: AbortController; tab: Window }>(undefined)
  const accountKind = registration ? '小程序' : account ? wechatType(account) : undefined
  const adding = !registration && !account && !scanKind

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
      if (registration) query.set('registration_id', registration.id)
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
    title={scanKind ? '微信扫码授权' : registration ? '补充小程序授权' : account ? '重新授权' : '添加微信账号'}
    open={open} onCancel={close} afterClose={onClose} mask={{ closable: false }} focusable={{ focusTriggerAfterClose: true }}
    footer={scanKind ? null : <div className="authorization-footer">
      {adding && <a href="https://mp.weixin.qq.com/" target="_blank" rel="noopener noreferrer">前往微信公众平台创建账号 <ExportOutlined aria-hidden /></a>}
      <Button onClick={close}>关闭</Button>
    </div>}>
    {scanKind ? <>
      <p className="authorization-workspace subtle">当前工作空间「{workspace.name}」</p>
      <ScanCode id={id} registrationId={registration?.id} authType={authorizationType(scanKind)} open={open}
        onSuccess={appid => notifyAuthorized(id, appid)} onClose={close} onReturn={registration ? close : viewAccount} />
    </> : <>
      {accountKind ? <>
        <p className="subtle">{registration ? `请小程序管理员将 ${registration.appid} 授权给「${workspace.name}」。系统将核对 AppID。`
          : `${account?.nick_name || account?.appid} · ${accountKind}`}</p>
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
        {canManageAccounts(workspace, 'mp.registration.manage') && <section className="registration-entry">
          <div><h3>还没有小程序？</h3><p className="subtle">使用企业或个人资料注册，也可以复用已认证的公众号主体。</p></div>
          <Button disabled={pendingKind !== undefined} onClick={() => {
            close()
            void navigate(registrationPagePath(id))
          }}>注册小程序</Button>
        </section>}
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

export function useWeChatAccounts(id: string | null, revision = 0) {
  const [data, refresh] = useRequest<Rows>(id === null ? null : `${workspacePath(id)}/authorizers`, { keepData: true, revision })
  useEffect(() => {
    if (id === null) return
    return watchAuthorization(id, refresh)
  }, [id, refresh])
  return [data, refresh] as const
}

export interface AccountProfile extends WeChatAccount { principal_name?: string; alias?: string; user_name?: string; verify_type?: number }

export function useWeChatAccount(tid: string, appid?: string) {
  const [profile, retry] = useRequest<AccountProfile>(appid ? authorizerPath(tid, appid) : null, { keepData: true })
  useEffect(() => {
    if (!appid) return
    return watchAuthorization(tid, updated => { if (updated === appid) retry() })
  }, [tid, appid, retry])
  return [profile, retry] as const
}

function OpenAccountOverview({ tid, appid }: { tid: string; appid: string }) {
  const [result, retry] = useOpenAccounts(tid)
  const data = result.status === 'success' ? result.data : undefined
  const row = data?.accounts.find(item => item.appid === appid)
  const group = data?.groups.find(item => item.open_appid === row?.open_appid)
  return <section className="panel">
    <PanelHeading title="开放平台账号" action={<Link to={openAccountsPath(tid)}>查看绑定关系</Link>} />
    {result.status === 'loading' ? <Loading /> : result.status === 'error' ? <RequestError error={result.error} retry={retry} /> :
      row ? <dl className="account-detail-fields">
        <div><dt>绑定状态</dt><dd>{relationship(row)}{row.check_failed && ' · 最近核实失败'}</dd></div>
        {row.state === 'bound' && <div><dt>所属账号</dt><dd>{group?.name || '未命名'}</dd></div>}
        {row.open_appid && <div><dt>开放平台 AppID</dt><dd><Typography.Text copyable>{row.open_appid}</Typography.Text></dd></div>}
        <div><dt>最近核实</dt><dd>{checkedTime(row.checked_at)}</dd></div>
      </dl> : '暂无可见的绑定信息'}
  </section>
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
  const checkEntry = profile.status === 'success' && profile.data.account_type === 1 &&
    profile.data.auth_status === 1
  const [oaEntry, retryEntry] = useRequest<{ enabled: boolean }>(checkEntry ? `${path}/oa-entry` : null)
  const oaEnabled = oaEntry.status === 'success' && oaEntry.data.enabled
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
  const canReauthorize = canAuthorize && row.account_type === 1 && row.auth_status === 1
  const canRefresh = workspace.permissions.includes('token.refresh')
  const canRemove = workspace.permissions.includes('authorizer.unbind')
  const operations = [
    { key: 'content/drafts', label: '内容管理' }, { key: 'menu', label: '自定义菜单' }, { key: 'auto-reply', label: '自动回复' },
    ...(row.service_type === 2 ? [
      { key: 'subscription-notices', label: '订阅通知' }, { key: 'template-messages', label: '模板消息' },
    ] as const : []),
  ] as const
  const official = row.account_type === 1
  const items = [{ key: 'overview', label: '账号概览' },
    ...(official || row.account_type === 2 ? [{ key: 'basic-info', label: '基本信息' }] : []),
    ...(row.account_type === 2 ? [
      ...(row.auth_status === 1 && (workspace.role === 'owner' || workspace.permissions.includes('mp.users.view'))
        ? [{ key: 'users', label: '用户列表' }] : []),
      { key: 'filing', label: '认证与备案' }, { key: 'versions', label: '版本与发布' }, { key: 'audits', label: '审核记录' }, { key: 'categories', label: '服务类目' },
      { key: 'subscribe-messages', label: '订阅消息' }, { key: 'privacy', label: '隐私' },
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
        <PanelHeading title="账号信息" action={canAuthorize && row.auth_status === 1 && <SyncProfile tid={workspace.tenant_id} appid={appid} />} />
        <dl className="account-detail-fields">
          <div><dt>主体名称</dt><dd>{row.principal_name || '—'}</dd></div>
          <div><dt>AppID</dt><dd><Typography.Text className="account-detail-mono" copyable={{ text: row.appid }}>{row.appid}</Typography.Text></dd></div>
          <div><dt>账号类型</dt><dd>{wechatType(row)}</dd></div>
        </dl>
      </section>
      {row.auth_status === 1 && canManageAccounts(workspace, 'open_account.manage') && <OpenAccountOverview tid={workspace.tenant_id} appid={appid} />}
      {(canReauthorize || canRefresh || canRemove) && <section className="panel">
        <PanelHeading title="授权管理" />
        {canReauthorize && <div className="action-row"><div><h3>重新授权</h3>
          <p className="subtle">需要补充公众号权限时，重新选择要授权的权限集。</p>
        </div><Button onClick={() => onReauthorize(row)}>重新授权</Button></div>}
        {canRefresh && <div className="action-row"><div><h3>刷新令牌</h3><p className="subtle" role="status">
          {expiry ? <>本次刷新后到期时间 <span className="account-detail-mono">{new Date(expiry).toLocaleString('zh-CN')}</span></>
            : '从微信获取新令牌，完成后显示到期时间。'}
        </p></div><Button loading={busy} onClick={() => void refreshToken()}>刷新令牌</Button></div>}
        {canRemove && <div className="action-row"><div><h3>移除账号</h3><p className="subtle">成员将无法在此工作空间管理这个微信账号。</p></div>
          <RemoveAccount mini={row.account_type === 2} path={path} name={name} onRemoved={onRemoved} /></div>}
        {canRefresh && <div className="account-action-feedback" role="status">{error && <span className="account-action-error">{error}</span>}</div>}
      </section>}
    </>}
    {selection === 'filing' && (row.auth_status !== 1
      ? <Alert type="warning" showIcon title={canAuthorize ? '此小程序的授权已失效。' : '此小程序的授权已失效，请联系管理员重新授权。'}
          action={canAuthorize && <Button onClick={() => onReauthorize(row)}>重新授权</Button>} />
      : <MPFiling key={path} tid={workspace.tenant_id} appid={appid} onAuthorize={canAuthorize ? () => onReauthorize(row) : undefined} />)}
    {selection === 'basic-info' && (row.auth_status !== 1
      ? <Alert type="warning" showIcon title={canAuthorize ? '此账号的微信授权已失效。' : '此账号的微信授权已失效，请联系管理员重新授权。'}
          action={canAuthorize && <Button onClick={() => onReauthorize(row)}>重新授权</Button>} />
      : <MPProfile key={path} path={path} tid={workspace.tenant_id} account={row}
          canManage={workspace.role === 'owner' || workspace.permissions.includes(official ? 'oa.profile.manage' : 'mp.profile.manage')} />)}
    {selection === 'categories' && (row.auth_status !== 1
      ? <Alert type="warning" showIcon title="此小程序的授权已失效，请重新授权后管理服务类目。"
          action={canAuthorize && <Button onClick={() => onReauthorize(row)}>重新授权</Button>} />
      : <MPCategories key={path} path={path} canManage={workspace.role === 'owner' || workspace.permissions.includes('mp.category.manage')} />)}
    {selection === 'subscribe-messages' && (row.auth_status !== 1
      ? <Alert type="warning" showIcon title="此小程序的授权已失效，请重新授权后查看订阅消息。"
          action={canAuthorize && <Button onClick={() => onReauthorize(row)}>重新授权</Button>} />
      : <MPSubscribe tid={workspace.tenant_id} appid={appid} sender={row.nick_name || appid} avatar={row.head_img}
          canViewUsers={workspace.role === 'owner' || workspace.permissions.includes('mp.users.view')}
          canManage={workspace.role === 'owner' || workspace.permissions.includes('mp.subscribe.manage')}
          canSend={workspace.role === 'owner' || workspace.permissions.includes('mp.subscribe.send')} />)}
    {selection === 'privacy' && <PrivacySettings key={path} path={path} account={row}
      canManage={workspace.role === 'owner' || workspace.permissions.includes('mp.privacy.manage')} />}
    {selection === 'users' && <MPUsers key={path} path={path} />}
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

  const oaActions = oaEnabled && <Space size={16}>
    {operations.map(({ key, label }) => <a key={key} className="oa-shortcut" target="_blank" rel="noopener"
      href={oaEntryPath({ tid: workspace.tenant_id, appid, page: key })}>{label} <ExportOutlined aria-hidden /></a>)}
    <Button type="primary" href={oaEntryPath({ tid: workspace.tenant_id, appid, page: 'overview' })}
      target="_blank" rel="noopener" icon={<ExportOutlined />} iconPlacement="end">进入公众号工作台</Button>
  </Space>
  return <div className="account-detail">
    {checkEntry && oaEntry.status === 'success' && !oaEnabled && <Alert type="info" showIcon title={oaConfigHint} />}
    {checkEntry && oaEntry.status === 'error' && <RequestError error={oaEntry.error} retry={retryEntry} />}
    <Tabs activeKey={selection} tabBarExtraContent={oaActions || undefined}
      items={items.map(item => ({ ...item, children: item.key === selection ? content : undefined }))}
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

function RemoveAccount({ mini, path, name, onRemoved }: { mini: boolean; path: ReturnType<typeof authorizerPath>; name: string; onRemoved: () => void }) {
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
      {mini && <p>认证与备案草稿不会随账号迁移。资料和原件保留在当前工作空间。在办申请结束后才能移除。<Link to={`${path}/filing`} onClick={() => setVisible(false)}>查看办理进度</Link></p>}
      {error && <Alert type="error" title={error} showIcon />}
    </Modal></>
}
