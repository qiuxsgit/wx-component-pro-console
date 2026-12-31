import { Alert, App, Button, Dropdown, Menu, Modal } from 'antd'
import { ApartmentOutlined, ReadOutlined, AppstoreAddOutlined, AppstoreOutlined, BookOutlined, BarChartOutlined, CheckOutlined, CodeOutlined, DownOutlined, MenuFoldOutlined, MenuUnfoldOutlined, RightOutlined, KeyOutlined, LogoutOutlined, PlusOutlined, SafetyOutlined, SearchOutlined, SettingOutlined, TeamOutlined, UnorderedListOutlined } from '@ant-design/icons'
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, matchPath, Navigate, Route, Routes, useLocation, useMatch, useNavigate, useParams } from 'react-router-dom'
import { analyticsAccess } from './lib/analytics'
import { AccountNavigation } from './AccountNavigation'
import { projectsPath, type Project } from './lib/projects'
import { ProjectHeading, ProjectNavigation } from './pages/projects/ProjectNavigation'
import { Workbench } from './pages/Workbench'
import { WorkspaceCredits } from './WorkspaceCredits'
import { api, ApiError, errorText } from './lib/api'
import type { AuthorizationReturn } from './lib/authorization'
import type { RegistrationReturn } from './lib/miniProgramRegistration'
import { canManageAccounts, workspaceHome, workspacePath, type Account, type WeChatAccount, type Workspace, type WorkspaceDetail } from './lib/model'
import { oaEntryPath, readOAEntry } from './lib/oaEntry'
import { OAEntry } from './pages/OAEntry'
import { useRequest } from './lib/useRequest'
import { AccountDetail, AuthorizationDialog, ReturnPage, useWeChatAccount, useWeChatAccounts } from './pages/Accounts'
import { MPMaterials } from './pages/MPMaterials'
import { OpenAccounts } from './pages/OpenAccounts'
import { AccessKeys } from './pages/AccessKeys'
import { Auth } from './pages/Auth'
import { MiniProgramRegistrationPage } from './pages/MiniProgramRegistration'
import { PersonalSettings } from './pages/Profile'
import { TokenPage } from './pages/projects/Tokens'
import { OperationLogs, Templates } from './pages/Records'
import { CreateWorkspace, EntryNotifications, firstWorkspace, NotificationCenter, SpaceSelection } from './pages/Spaces'
import { Team } from './pages/Team'
import { WorkspaceSettings } from './pages/WorkspaceSettings'
import { AccountIdentity, Brand, FollowWeChat, Loading, NotificationTrigger, RequestError, useBrand, WeChatAccountHeading } from './ui'

const Analytics = lazy(() => import('./pages/analytics/Analytics').then(module => ({ default: module.Analytics })))
const Projects = lazy(() => import('./pages/projects/Projects').then(module => ({ default: module.Projects })))
const ProjectDialog = lazy(() => import('./pages/projects/Projects').then(module => ({ default: module.ProjectDialog })))
const profileRoute = 'settings/profile'
const profilePath = `/${profileRoute}`

function legacyTokenSearch(search: string) {
  const params = new URLSearchParams(search)
  if (params.get('tab') !== 'tokens') return null
  if (params.size === 1) return ''
  const ticket = params.get('mcp_confirm')
  return params.size === 2 && ticket && /^[A-Za-z0-9_-]{26}$/.test(ticket) ? `?mcp_confirm=${ticket}` : null
}

function isOAEntry(path: string) {
  return path.startsWith('/oa-entry?') && readOAEntry(path.slice('/oa-entry'.length)) !== null
}

export function loginReturnPath(pathname: string, search: string) {
  if (matchPath('/tenants/:tid/settings/profile', pathname) && legacyTokenSearch(search) !== null) return pathname + search
  if (matchPath('/tenants/:tid/mcp-tokens', pathname) && /^\?mcp_confirm=[A-Za-z0-9_-]{26}$/.test(search)) return pathname + search
  if (pathname === '/oa-entry') return isOAEntry(pathname + search) ? pathname + search : '/'
  return pathname.endsWith('/authorizers/return') ? '/' : pathname
}

export function WorkspaceApplication({ initialCallback, initialRegistrationReturn }: {
  initialCallback?: AuthorizationReturn; initialRegistrationReturn?: RegistrationReturn
}) {
  const [account, setAccount] = useState<Account | null>()
  const [callback, setCallback] = useState(initialCallback)
  const [registrationReturn, setRegistrationReturn] = useState(initialRegistrationReturn)
  const [failure, setFailure] = useState<unknown>()
  const [banner, setBanner] = useState('')
  const [load, setLoad] = useState(0)
  const [logout, setLogout] = useState(false)
  const [loggingOut, setLoggingOut] = useState(false)
  const [logoutError, setLogoutError] = useState('')
  const location = useLocation()
  const navigate = useNavigate()

  useEffect(() => {
    const controller = new AbortController()
    void api<Account>('/auth/me', { signal: controller.signal }).then(value => {
      if (!controller.signal.aborted) setAccount(value)
    }).catch(error => {
      if (controller.signal.aborted) return
      if (error instanceof ApiError && error.code === 401) {
        setAccount(null)
        setRegistrationReturn(undefined)
      } else setFailure(error)
    })
    return () => controller.abort()
  }, [load])

  useEffect(() => {
    if (!account) return
    function expired() {
      setAccount(null)
      setCallback(undefined)
      setRegistrationReturn(undefined)
      setBanner('登录已过期，请重新登录。')
      const path = loginReturnPath(location.pathname, location.search)
      void navigate('/login', { replace: true, state: { returnTo: path } })
    }
    window.addEventListener('workspace-session-expired', expired)
    return () => window.removeEventListener('workspace-session-expired', expired)
  }, [account, location.pathname, location.search, navigate])

  if (failure) return <div className="entry-main"><RequestError error={failure} retry={() => { setFailure(undefined); setLoad(value => value + 1) }} /></div>
  if (account === undefined) return <Loading />

  const requestedLogout = !!account && matchPath('/tenants/:tid/workbench', location.pathname) !== null && location.search === '?logout=1'
  function cancelLogout() {
    if (loggingOut) return
    setLogout(false)
    setLogoutError('')
    if (requestedLogout) void navigate(location.pathname, { replace: true })
  }

  const loginPath = loginReturnPath(location.pathname, location.search)
  const requestedPath: unknown = location.state?.returnTo
  const returnTo = typeof requestedPath === 'string' && !requestedPath.includes('\\') &&
    (requestedPath === profilePath || requestedPath === '/notifications' || requestedPath === '/invitations' || isOAEntry(requestedPath) ||
      /^\/tenants\/\d+(?:\/|$)/.test(requestedPath))
    ? requestedPath : '/'

  function logIn(next: Account) {
    setAccount(next)
    setBanner('')
  }

  function reset(message = '密码已保存，请重新登录。', nextPath = returnTo) {
    setAccount(null)
    setCallback(undefined)
    setRegistrationReturn(undefined)
    setBanner(message)
    void navigate('/login', { replace: true, state: { returnTo: nextPath } })
  }

  async function signOut() {
    setLoggingOut(true)
    setLogoutError('')
    try {
      await api('/auth/logout', { method: 'POST' })
      setAccount(null)
      setCallback(undefined)
      setRegistrationReturn(undefined)
      setLogout(false)
      setBanner('')
      await navigate('/login', { replace: true })
    } catch (error) { setLogoutError(errorText(error)) } finally { setLoggingOut(false) }
  }

  return <><Routes>
    <Route path="/login" element={account ? <Navigate to={returnTo} replace /> : <Auth key="login" page="login" account={null} onLogin={logIn} onReset={reset} banner={banner} />} />
    <Route path="/register" element={account ? <Navigate to={returnTo} replace /> : <Auth key="register" page="register" account={null} onLogin={logIn} onReset={reset} />} />
    <Route path="/password" element={<Auth key="password" page="password" account={account} onLogin={logIn} onReset={reset} />} />
    <Route path="/oa-entry" element={account ? <OAEntry key={location.search} search={location.search} onExpired={() => reset('登录已过期，请重新登录。', loginPath)} />
      : <Navigate to="/login" replace state={{ returnTo: loginPath }} />} />
    <Route path="/*" element={account ? <SignedIn key={account.account_id} account={account} callback={callback} registrationReturn={registrationReturn} onLogout={() => setLogout(true)}
      onNicknameChange={nickname => setAccount(current => current && { ...current, nickname })}
      onReauthenticate={message => reset(message, location.pathname)} /> :
      <Navigate to="/login" replace state={{ returnTo: loginPath }} />} />
  </Routes>
    <Modal centered title="退出登录" open={logout || requestedLogout} onCancel={cancelLogout} onOk={() => void signOut()}
      confirmLoading={loggingOut} okText="退出登录" cancelText="取消" cancelButtonProps={{ disabled: loggingOut }}>
      <p>下次进入工作台时需要重新登录。</p>
      {logoutError && <Alert type="error" title={logoutError} showIcon />}
    </Modal>
  </>
}

interface AccountActions {
  onLogout: () => void
  onNicknameChange: (nickname: string) => void
  onReauthenticate: (message: string) => void
}

function SignedIn({ account, callback, registrationReturn, onLogout, ...profileActions }: AccountActions & {
  account: Account; callback?: AuthorizationReturn; registrationReturn?: RegistrationReturn
}) {
  const [spaces, reload] = useRequest<Workspace[]>('/tenants')
  const [creating, setCreating] = useState(false)
  const navigate = useNavigate()
  const { search, hash } = useLocation()
  const preference = `wechat-workspace:recent:${account.account_id}`
  const list = spaces.status === 'success' ? spaces.data : []
  const defaultWorkspace = spaces.status === 'success' ? firstWorkspace(list, localStorage.getItem(preference)) : undefined
  const profileWorkspace = defaultWorkspace ?? list.find(space => space.status === 1)

  function open(id: string) {
    localStorage.setItem(preference, id)
    void navigate(workspaceHome(id))
  }
  function created(space: Workspace) { setCreating(false); reload(); open(space.tenant_id) }
  function accepted(id: string) { reload(); open(id) }

  return <><Routes>
    <Route index element={spaces.status === 'loading' ? <Loading /> : spaces.status === 'error' ? <RequestError error={spaces.error} retry={reload} /> :
      <Navigate to={defaultWorkspace ? workspaceHome(defaultWorkspace.tenant_id) : '/tenants'} replace />} />
    <Route path="tenants" element={spaces.status === 'loading' ? <Loading /> : spaces.status === 'error' ? <RequestError error={spaces.error} retry={reload} /> :
      <SpaceSelection account={account} spaces={list} onOpen={space => open(space.tenant_id)} onCreate={() => setCreating(true)}
        onCreated={created} onAccepted={accepted} onLogout={onLogout} />} />
    <Route path="invitations" element={<Navigate to={{ pathname: '/notifications', search, hash }} replace />} />
    <Route path="notifications" element={<EntryNotifications account={account} onAccepted={accepted} onLogout={onLogout} />} />
    <Route path={profilePath} element={spaces.status === 'loading' ? <Loading /> : spaces.status === 'error' ? <RequestError error={spaces.error} retry={reload} /> :
      <Navigate to={profileWorkspace ? `${workspacePath(profileWorkspace.tenant_id)}${profilePath}` : '/tenants'} replace />} />
    <Route path="tenants/:tid/*" element={<WorkspaceRoute account={account} spaces={list} callback={callback} registrationReturn={registrationReturn}
      onSelect={open} onCreate={() => setCreating(true)} onInvitationAccepted={accepted} onLogout={onLogout} reload={reload} {...profileActions} />} />
    <Route path="*" element={<Navigate to="/" replace />} />
  </Routes>
    <CreateWorkspace open={creating} onClose={() => setCreating(false)} onCreated={created} />
  </>
}

interface WorkspaceProps extends AccountActions {
  account: Account; spaces: Workspace[]; callback?: AuthorizationReturn; registrationReturn?: RegistrationReturn; onSelect: (id: string) => void
  onCreate: () => void; onInvitationAccepted: (id: string) => void; reload: () => void
}

function WorkspaceRoute(props: WorkspaceProps) {
  const { tid = '' } = useParams()
  return <WorkspaceShell key={tid} tid={tid} {...props} />
}

function WorkspaceShell({ tid, account, spaces, callback, registrationReturn, onSelect, onCreate, onInvitationAccepted, onLogout, onNicknameChange, onReauthenticate, reload }: WorkspaceProps & { tid: string }) {
  const { wechat, showAgencyAds } = useBrand()
  const { message } = App.useApp()
  const [scopeRevision, setScopeRevision] = useState(0)
  const [analyticsBlocked, setAnalyticsBlocked] = useState(false)
  const [focusReview, setFocusReview] = useState(false)
  const lastDenied = useRef('')
  const analyticsActive = !!useMatch('/tenants/:tid/analytics')
  const registrationActive = !!useMatch('/tenants/:tid/mini-program-registration/:attemptId?')
  const openAccountsActive = !!useMatch('/tenants/:tid/open-accounts')
  const reviewAccess = registrationActive || openAccountsActive
  const [detail, refresh] = useRequest<WorkspaceDetail>(workspacePath(tid), { keepData: analyticsActive || reviewAccess, revision: scopeRevision })
  useEffect(() => {
    if (!reviewAccess) return
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [reviewAccess, refresh])
  const [accounts, refreshAccounts] = useWeChatAccounts(detail.status === 'success' ? tid : null, scopeRevision)
  const [checkedApps] = useState(() => new Set<string>())
  const [authorization, setAuthorization] = useState<WeChatAccount | null | undefined>()
  const location = useLocation()
  const navigate = useNavigate()
  const accountMatch = useMatch('/tenants/:tid/authorizers/:appid/:detail?')
  const appid = accountMatch?.params.appid === 'return' ? undefined : accountMatch?.params.appid
  const profileRequest = useWeChatAccount(tid, detail.status === 'success' ? appid : undefined)
  const [profile] = profileRequest
  const [collapsed, setCollapsed] = useState(false)
  const [creatingProject, setCreatingProject] = useState(false)
  const [workspaceMenuOpen, setWorkspaceMenuOpen] = useState(false)
  const [accountMenuOpen, setAccountMenuOpen] = useState(false)
  const workspaceTrigger = useRef<HTMLButtonElement>(null)
  const accountTrigger = useRef<HTMLButtonElement>(null)
  const base = workspacePath(tid)
  const can = (key: string) => detail.status === 'success' && detail.data.permissions.includes(key)
  const canAuthorize = can('authorizer.authorize')
  const owner = detail.status === 'success' && detail.data.role === 'owner'
  const canRegister = detail.status === 'success' && canManageAccounts(detail.data, 'mp.registration.manage')
  const canManageKeys = detail.status === 'success' && canManageAccounts(detail.data, 'access_key.manage')
  const canOpenAccounts = detail.status === 'success' && canManageAccounts(detail.data, 'open_account.manage')
  const denied = (name: string) => <Alert type="warning" showIcon title={`无权访问「${name}」`}
    description="当前账号没有访问权限，请联系工作空间所有者。" action={<Link to={workspaceHome(tid)}>返回工作台</Link>} />
  const readAnalytics = detail.status === 'success' && analyticsAccess(detail.data).visible
  const readMaterials = owner || can('mp.material.view')
  const readProjects = owner || can('project.read')
  const canOpenProjects = readProjects || can('project.create')
  const [projects, reloadProjects] = useRequest<{ items: Project[] }>(readProjects ? projectsPath(tid) : null, { keepData: true, revision: scopeRevision })
  const projectMatch = useMatch('/tenants/:tid/projects/:pid')
  const selectedProject = projects.status === 'success' && projects.data.items.find(p => p.id === projectMatch?.params.pid)
  const accountRows = accounts.status === 'success' ? accounts.data.items : []
  const newProject = () => setCreatingProject(true)
  const detailName = detail.status === 'success' ? detail.data.name.trim() : ''
  const workspaceName = detailName || spaces.find(space => space.tenant_id === tid)?.name.trim() || '工作空间'
  const names: [string, string, ReactNode][] = [
    ...(canRegister ? [['mini-program-registration', '注册小程序', <AppstoreAddOutlined />] as [string, string, ReactNode]] : []),
    ...(canOpenAccounts ? [['open-accounts', '开放平台账号', <ApartmentOutlined />] as [string, string, ReactNode]] : []),
    ['templates', '代码模板', <BookOutlined />],
    ...(can('oplog.view') ? [['oplog', '操作日志', <SearchOutlined />] as [string, string, ReactNode]] : []),
    ...(canManageKeys ? [['access-keys', '访问密钥', <KeyOutlined />] as [string, string, ReactNode]] : []),
    ['mcp-tokens', 'MCP 令牌', <CodeOutlined />],
    ['settings', '工作空间设置', <SettingOutlined />],
  ]
  const route = location.pathname.slice(base.length + 1).replace(/\/$/, '')
  const profileActive = route === profileRoute
  const tokenSearch = profileActive ? legacyTokenSearch(location.search) : null
  const active = profileActive ? profileRoute : route.split('/')[0] || 'workbench'
  const checking = !!(detail.status === 'success' && detail.refreshing || accounts.status === 'success' && accounts.refreshing ||
    readProjects && projects.status === 'success' && projects.refreshing)
  const analyticsScope = analyticsActive && detail.status === 'success' ? JSON.stringify([
    analyticsAccess(detail.data), accountRows.map(a => [a.appid, a.auth_status]).sort(),
    projects.status === 'success' ? projects.data.items.map(p => [p.id, p.appids?.slice().sort()]).sort() : [],
  ]) : ''
  function reviewAnalytics() {
    setFocusReview(false)
    lastDenied.current = ''
    setAnalyticsBlocked(false)
    setScopeRevision(n => n + 1)
  }
  useEffect(() => {
    if (!analyticsActive || checking || detail.status !== 'success' || accounts.status !== 'success') return
    function onFocus() {
      // 切回窗口只核验工作空间范围，范围未变时保留看板和所有打开的弹窗。
      setFocusReview(true)
      lastDenied.current = ''
      refresh()
      refreshAccounts()
      if (readProjects) reloadProjects()
    }
    let pending = false
    function denied(event: Event) {
      if (pending || (event as CustomEvent<string>).detail !== tid) return
      pending = true
      // Retry once for this scope. An unchanged scope that still fails needs an explicit retry.
      setFocusReview(false)
      if (lastDenied.current === analyticsScope) setAnalyticsBlocked(true)
      else {
        lastDenied.current = analyticsScope
        setScopeRevision(n => n + 1)
      }
    }
    window.addEventListener('workspace-analytics-forbidden', denied)
    window.addEventListener('focus', onFocus)
    return () => {
      window.removeEventListener('workspace-analytics-forbidden', denied)
      window.removeEventListener('focus', onFocus)
    }
  }, [analyticsActive, checking, detail, accounts, analyticsScope, tid, refresh, refreshAccounts, readProjects, reloadProjects])
  const label = ({workbench: '工作台', analytics: '数据分析', team: '团队', projects: '项目', 'filing-materials': '认证与备案资料库', notifications: '通知中心',
    [profileRoute]: '个人设置', authorizers: '微信账号'} as Record<string,string>)[active] ?? names.find(([key]) => key === active)?.[1]
  const changed = () => { refresh(); reload() }
  const accountRemoved = () => { refreshAccounts(); void navigate(workspaceHome(tid), { replace: true }) }

  return <div className={collapsed ? 'workspace-layout collapsed' : 'workspace-layout'}>
    <header className="top-bar">
      <Button type="text" aria-label={collapsed ? '展开侧栏' : '收起侧栏'} aria-expanded={!collapsed}
        icon={collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />} onClick={() => setCollapsed(!collapsed)} />
      <span className="top-bar-divider" aria-hidden />
      <Dropdown trigger={['click']} placement="bottomRight" autoFocus open={workspaceMenuOpen} onOpenChange={setWorkspaceMenuOpen}
        popupRender={menu => <div className="top-bar-popup top-bar-workspace-popup"><div className="top-bar-popup-title">切换工作空间</div>{menu}</div>}
        menu={{ selectable: true, selectedKeys: [tid], items: [...spaces.map(space => ({
          key: space.tenant_id, icon: <ApartmentOutlined aria-hidden />, disabled: space.status !== 1,
          'aria-current': space.tenant_id === tid ? true : undefined,
          label: <span className="top-bar-space-option"><span className="top-bar-space-name" title={space.name}>{space.name}</span>
            {space.status !== 1 && <span className="top-bar-space-status">已停用</span>}
            {space.tenant_id === tid && <CheckOutlined aria-hidden />}
          </span>,
        })), { type: 'divider' }, { key: 'browse', icon: <UnorderedListOutlined aria-hidden />, label: '查看全部工作空间' },
        { key: 'create', icon: <PlusOutlined aria-hidden />, label: '创建工作空间' }],
        onClick: ({ key }) => { if (key === 'create') onCreate(); else if (key === 'browse') void navigate('/tenants'); else onSelect(key) },
        onKeyDown: event => {
          if (event.key !== 'Escape') return
          event.stopPropagation()
          setWorkspaceMenuOpen(false)
          workspaceTrigger.current?.focus()
        } }}>
        <Button ref={workspaceTrigger} type="text" className="top-bar-menu-trigger top-bar-workspace-trigger" title={workspaceName}
          aria-label={`切换工作空间，当前为${workspaceName}`} aria-haspopup="menu" aria-expanded={workspaceMenuOpen}>
          <span className="top-bar-workspace-icon"><ApartmentOutlined aria-hidden /></span>
          <span className="top-bar-space-name">{workspaceName}</span><DownOutlined className="top-bar-caret" aria-hidden />
        </Button>
      </Dropdown>
      <RightOutlined className="top-bar-caret" aria-hidden />
      {profile.status === 'success' ? <WeChatAccountHeading account={profile.data} /> :
        selectedProject ? <ProjectHeading tid={tid} project={selectedProject} accounts={accountRows} /> :
        <span className="workspace-route">{label}</span>}
      <div className="top-bar-actions">
      {detail.status === 'success' && <WorkspaceCredits workspaceId={tid} name={workspaceName} />}
      <NotificationTrigger to={`${base}/notifications`} />
      <span className="top-bar-divider" aria-hidden />
      <Dropdown trigger={['click']} placement="bottomRight" autoFocus open={accountMenuOpen} onOpenChange={setAccountMenuOpen}
        popupRender={menu => <div className="top-bar-popup"><div className="top-bar-popup-identity"><AccountIdentity account={account} /></div>{menu}</div>}
        menu={{ items: [{ key: `${base}/${profileRoute}`, icon: <SafetyOutlined aria-hidden />, label: '个人设置' },
          { key: 'logout', icon: <LogoutOutlined aria-hidden />, label: '退出登录' }],
        onClick: ({ key }) => { if (key === 'logout') onLogout(); else void navigate(key) },
        onKeyDown: event => {
          if (event.key !== 'Escape') return
          event.stopPropagation()
          setAccountMenuOpen(false)
          accountTrigger.current?.focus()
        } }}>
        <Button ref={accountTrigger} type="text" className="top-bar-menu-trigger top-bar-account-trigger"
          aria-label="账号菜单" aria-haspopup="menu" aria-expanded={accountMenuOpen}>
          <AccountIdentity account={account} /><DownOutlined className="top-bar-caret" aria-hidden />
        </Button>
      </Dropdown>
    </div></header>
    <aside className="workspace-nav" hidden={collapsed}><Brand /><nav aria-label="工作空间导航">
      <Link className="workspace-home-link" to={workspaceHome(tid)} aria-current={active === 'workbench' ? 'page' : undefined}>
        <AppstoreOutlined aria-hidden />工作台
      </Link>
      <a className="workspace-home-link" href={oaEntryPath({ tid, page: 'workspace' })} target="_blank" rel="noopener">
        <ReadOutlined aria-hidden />公众号运营
      </a>
      {readAnalytics && <Link className="workspace-home-link" to={`${base}/analytics`} aria-current={active === 'analytics' ? 'page' : undefined}>
        <BarChartOutlined aria-hidden />数据分析
      </Link>}
      <Link className="workspace-home-link" to={`${base}/team`} aria-current={active === 'team' ? 'page' : undefined}>
        <TeamOutlined aria-hidden />团队
      </Link>
      {detail.status === 'success' && canOpenProjects && <ProjectNavigation workspace={detail.data} projects={projects} reloadProjects={reloadProjects} onCreate={newProject} />}
      {readMaterials && <Link className="workspace-home-link" to={`${base}/filing-materials`} aria-current={active === 'filing-materials' ? 'page' : undefined}>
        <SafetyOutlined aria-hidden />认证与备案资料库
      </Link>}
      {detail.status === 'success' && <section className="account-nav" aria-labelledby="workspace-account-nav-title">
        <div className="account-nav-heading"><h2 id="workspace-account-nav-title">微信账号</h2>
          {canAuthorize && <Button type="text" size="small" className="account-nav-add" icon={<PlusOutlined aria-hidden />}
            aria-label="添加账号" title="添加账号" onClick={() => setAuthorization(null)} />}
        </div>
        {accounts.status === 'loading' && <p className="account-nav-state" role="status">正在加载微信账号…</p>}
        {accounts.status === 'error' && <div className="account-nav-state"><p role="status">微信账号加载失败</p>
          <Button type="link" size="small" onClick={refreshAccounts}>重试</Button></div>}
        {accounts.status === 'success' && (accounts.data.items.length
          ? <AccountNavigation tid={tid} accounts={accounts.data.items} appid={appid} />
          : <p className="account-nav-state">{detail.data.role === 'user' ? '你还没有可管理的微信账号' : '这里还没有微信账号'}</p>)}
      </section>}
      <div className="nav-group-label">管理</div>
      <Menu mode="inline" selectedKeys={[active]} items={names.map(([key, label, icon]) => ({ key, label, icon }))}
        onClick={({ key }) => { void navigate(`${base}/${key}`) }} /></nav>
      <FollowWeChat wechat={wechat} />
    </aside>
    <main className="work-main">
      {detail.status === 'loading' && <Loading />}
      {detail.status === 'error' && <><RequestError error={detail.error} retry={refresh} /><Button type="link" onClick={() => void navigate('/tenants')}>切换工作空间</Button></>}
      {detail.status === 'success' && <Routes>
        <Route index element={<Navigate to={`${base}/workbench`} replace />} />
        <Route path="workbench" element={<Workbench workspace={detail.data} account={account}
          projects={projects} reloadProjects={reloadProjects} onCreate={newProject} accounts={accounts} retry={refreshAccounts} onAuthorize={setAuthorization} />} />
        <Route path="analytics" element={readAnalytics ? <Suspense fallback={<Loading />}>
          {accounts.status === 'loading' ? <Loading /> : accounts.status === 'error' ? <RequestError error={accounts.error} retry={refreshAccounts} /> :
            analyticsBlocked ? <Alert type="warning" title="当前分析范围不可用" action={<Button onClick={reviewAnalytics}>重新核验权限</Button>} /> :
            <Analytics key={analyticsScope} showAgencyAds={showAgencyAds} workspace={detail.data} accounts={accountRows} projects={projects.status === 'success' ? projects.data.items : []}
              checking={checking && !focusReview} review={reviewAnalytics} scopeRevision={scopeRevision} />}
        </Suspense> : <Alert type="warning" showIcon title="你没有查看数据分析的权限" />} />
        <Route path="authorizers" element={<Navigate to={workspaceHome(tid)} replace />} />
        <Route path="filing-materials" element={readMaterials
          ? <MPMaterials key={tid} tid={tid} accounts={accountRows} manage={owner || can('mp.filing.manage')} />
          : <Alert type="warning" showIcon title="你没有查看认证与备案资料的权限" />} />
        <Route path="open-accounts" element={canOpenAccounts ?
          <OpenAccounts workspace={detail.data} checkedApps={checkedApps} /> : denied('开放平台账号')} />
        <Route path="mini-program-registration/:attemptId?" element={canRegister ?
          <MiniProgramRegistrationPage workspace={detail.data} actor={account} accounts={accountRows} callback={registrationReturn} />
          : denied('注册小程序')} />
        <Route path="authorizers/return" element={<ReturnPage id={tid} callback={callback} />} />
        <Route path="authorizers/:appid/:detail?" element={<AccountDetail key={appid} workspace={detail.data} profileRequest={profileRequest}
          onReauthorize={setAuthorization} onRemoved={accountRemoved} />} />
        <Route path="projects/:pid?" element={canOpenProjects ? <Suspense fallback={<Loading />}>
          <Projects workspace={detail.data} accounts={accountRows} projects={projects} reloadProjects={reloadProjects} />
        </Suspense> : <Alert type="warning" showIcon title="你没有查看项目的权限" />} />
        <Route path="team" element={<Team workspace={detail.data} section="members" onChanged={changed} />} />
        <Route path="team/invitations" element={<Team workspace={detail.data} section="invitations" onChanged={changed} />} />
        <Route path="team/roles" element={<Team workspace={detail.data} section="roles" onChanged={changed} />} />
        <Route path="notifications" element={<NotificationCenter onAccepted={onInvitationAccepted} />} />
        <Route path="templates" element={<Templates workspace={detail.data} />} />
        <Route path="access-keys" element={canManageKeys
          ? <AccessKeys key={tid} tid={tid} accounts={accounts.status === 'success' ? accounts.data.items : []} />
          : <Alert type="warning" showIcon title="你没有管理访问密钥的权限" />} />
        <Route path="oplog" element={<OperationLogs workspace={detail.data} />} />
        <Route path="mcp-tokens" element={<TokenPage workspace={detail.data} accounts={accountRows} canRead={readProjects} />} />
        <Route path={profileRoute} element={tokenSearch !== null
          ? <Navigate replace to={{ pathname: `${base}/mcp-tokens`, search: tokenSearch }} />
          : <PersonalSettings account={account} onNicknameChange={onNicknameChange} onReauthenticate={onReauthenticate} />} />
        <Route path="settings" element={<WorkspaceSettings workspace={detail.data} onChanged={changed} onExit={() => { reload(); void navigate('/tenants', { replace: true }) }} />} />
        <Route path="*" element={<Navigate to={`${base}/workbench`} replace />} />
      </Routes>}
    </main>
    {detail.status === 'success' && creatingProject && (owner || can('project.create')) && <Suspense fallback={<Loading />}>
      <ProjectDialog workspace={detail.data} accounts={accountRows} action={{ kind: 'create' }} close={() => setCreatingProject(false)}
        saved={() => { setCreatingProject(false); reloadProjects(); void message.success('项目已创建。') }} />
    </Suspense>}
    {detail.status === 'success' && canAuthorize && authorization !== undefined && <AuthorizationDialog workspace={detail.data}
      account={authorization} onClose={() => setAuthorization(undefined)} />}
  </div>
}
