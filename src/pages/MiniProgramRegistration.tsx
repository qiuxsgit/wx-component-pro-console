import { ArrowLeftOutlined, CheckCircleOutlined, ClockCircleOutlined, DownloadOutlined, ExclamationCircleOutlined,
  MobileOutlined, PlusOutlined, ReloadOutlined } from '@ant-design/icons'
import { Alert, Button, Empty, Input, Modal, Select, Space, Steps, Table, Tag, Typography, type StepsProps } from 'antd'
import { QRCodeCanvas } from 'qrcode.react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { api, ApiError, errorText } from '../lib/api'
import { watchAuthorization } from '../lib/authorization'
import {
  announceRegistration, confirmRegistration, registrationAttemptsPath, registrationHistoryPath, registrationPagePath,
  registrationPageSize, registrationPending, registrationResultPath, type RegistrationAttempt, type RegistrationKind,
  type RegistrationPageData, type RegistrationReturn,
} from '../lib/miniProgramRegistration'
import { authorizerPath, type Account, type WeChatAccount, type WorkspaceDetail } from '../lib/model'
import { useRequest } from '../lib/useRequest'
import { Loading, RequestError } from '../ui'
import { AuthorizationDialog } from './Accounts'
import { modes, registrationKinds, RegistrationChoices, RegistrationForm } from './RegistrationForm'

const registerStatus: Record<RegistrationAttempt['status'], { label: string; color?: string }> = {
  awaiting_confirmation: { label: '等待核验', color: 'processing' },
  processing: { label: '注册处理中', color: 'processing' },
  succeeded: { label: '已加入工作空间', color: 'success' },
  partial: { label: '待完成授权', color: 'warning' },
  failed: { label: '注册失败', color: 'error' },
  expired: { label: '已过期' },
  cancelled: { label: '已取消' },
  unknown: { label: '结果待确认', color: 'warning' },
}

function attemptStatus(attempt: RegistrationAttempt) {
  if (attempt.status === 'partial' && attempt.recovery === 'contact_platform') return { label: '待核对归属', color: 'warning' }
  if (attempt.status === 'processing' && attempt.appid) return { label: '正在加入工作空间', color: 'processing' }
  return registerStatus[attempt.status]
}

function outcomeMessage(attempt: RegistrationAttempt) {
  switch (attempt.status) {
    case 'awaiting_confirmation':
      if (attempt.kind === 'enterprise') return '请法人打开微信「公众平台安全助手」，找到创建小程序申请，在 24 小时内完成身份核验。'
      if (attempt.kind === 'personal' && !attempt.authorize_url) return '核验码暂不可用，请刷新进度核实微信结果。'
      if (attempt.kind === 'personal') return '请本人在 24 小时内用登记的微信号扫码完成核验。代办时，可下载核验码交给本人。'
      return '请在微信公众平台的页面扫码确认。如果已关闭微信页面，可以取消本次注册后重新发起。'
    case 'processing': return attempt.appid ? '小程序已注册，平台正在处理授权和归属。' : '微信正在处理本次注册。可以稍后从注册记录查看结果。'
    case 'succeeded': return '小程序注册成功，并在注册时加入了当前工作空间。'
    case 'partial': return attempt.recovery === 'contact_platform'
      ? '小程序已注册，平台已取得授权。请联系平台并提供 AppID，以核对工作空间归属。'
      : '小程序已注册。请联系新小程序管理员，在本次申请中补充授权，无需重新注册。'
    case 'failed': return attempt.message || '微信未完成本次注册，可以重新发起。'
    case 'expired': return '本次确认链接已过期，请重新发起。'
    case 'cancelled': return '本次注册已取消。'
    case 'unknown': return attempt.kind !== 'official'
      ? '微信注册结果待核实。请保留本次申请，联系平台并提供注册编号，核实前请勿重复申请。'
      : '请先到来源公众号后台的「小程序管理」核对。仍无法确认时，请联系平台并提供注册编号。'
  }
}

type Step = NonNullable<StepsProps['items']>[number]
const notStarted: Step = { content: '未开始', status: 'wait' }
const confirmed: Step = { content: '已确认', status: 'finish' }
const registered: Step = { content: '注册成功', status: 'finish' }

function attemptSteps(attempt: RegistrationAttempt | undefined, confirming: boolean, kind: RegistrationKind): Step[] {
  if (!attempt) return [{ content: kind === 'official' ? '待选择' : '待填写', status: 'process' }, notStarted, notStarted, notStarted]
  const selected: Step = { content: kind === 'official' ? '已选择' : '已提交', status: 'finish' }
  switch (attempt.status) {
    case 'awaiting_confirmation': return [selected, { content: confirming ? '正在提交确认' : kind === 'enterprise' ? '等待法人核验' : '等待扫码', status: 'process' }, notStarted, notStarted]
    case 'processing': return attempt.appid
      ? [selected, confirmed, registered, { content: '正在处理', status: 'process' }]
      : [selected, confirmed, { content: '微信处理中', status: 'process' }, notStarted]
    case 'succeeded': return [selected, confirmed, registered, { content: '已加入', status: 'finish' }]
    case 'partial': return [selected, confirmed, registered, { content: attemptStatus(attempt).label, status: 'wait', className: 'registration-step-warning' }]
    case 'failed': return [selected, kind === 'official' ? confirmed : { content: '未完成', status: 'wait' }, { content: '注册失败', status: 'error' }, notStarted]
    case 'unknown': return [selected, kind === 'official' ? confirmed : { content: '待核实', status: 'wait' }, { content: '结果待确认', status: 'wait', className: 'registration-step-warning' }, notStarted]
    case 'expired': return [selected, { content: '已过期', status: 'wait', className: 'registration-step-warning' }, notStarted, notStarted]
    case 'cancelled': return [selected, { content: '已取消', status: 'wait' }, notStarted, notStarted]
  }
}

export function RegistrationSteps({ attempt, confirming = false, kind = attempt?.kind ?? 'official' }: {
  attempt?: RegistrationAttempt; confirming?: boolean; kind?: RegistrationKind
}) {
  const stepTitles = [kind === 'official' ? '选择来源账号' : '填写资料', modes[kind].step, '微信注册', '加入工作空间']
  const steps = attemptSteps(attempt, confirming, kind)
  return <Steps className="registration-steps" responsive={false} size="small" current={steps.findIndex(step => step.status === 'process')}
    styles={{ item: { flex: 1 } }} items={stepTitles.map((title, index) => ({ title, ...steps[index] }))} />
}

const registrationDate = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'short', timeStyle: 'short', hourCycle: 'h23' })

function RegistrationTime({ value }: { value: string }) {
  return <time dateTime={value}>{registrationDate.format(new Date(value))}</time>
}

export function RegistrationOutcome({ attempt, workspaceName, children }: {
  attempt: RegistrationAttempt; workspaceName?: string; children?: ReactNode
}) {
  const [eventsOpen, setEventsOpen] = useState(false)
  const canvas = useRef<HTMLCanvasElement>(null)
  const verification = attempt.verification === 'verified' ? '已认证' : attempt.verification === 'unverified' ? '未认证' : '待确认'
  const waiting = attempt.status === 'awaiting_confirmation'
  const direct = attempt.kind !== 'official'
  const deadline = Date.parse(attempt.expires_at)
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!waiting || !direct || !deadline) return
    const timer = window.setTimeout(() => setNow(Date.now()), Math.max(0, deadline - Date.now()))
    return () => window.clearTimeout(timer)
  }, [deadline, waiting, direct])
  const qr = waiting && attempt.kind === 'personal' && now < deadline && attempt.authorize_url
  const status = attemptStatus(attempt)
  const title = waiting ? { enterprise: '等待法人微信核验', personal: '等待本人扫码核验', official: '等待公众号管理员确认' }[attempt.kind]
    : status.label

  function download() {
    if (!canvas.current || Date.now() >= deadline) return
    const link = document.createElement('a')
    link.href = canvas.current.toDataURL('image/png')
    link.download = `个人注册核验码-${attempt.id}.png`
    link.click()
  }

  return <div className="registration-detail">
    <div className="registration-result" aria-live="polite">
      {qr ? <QRCodeCanvas ref={canvas} title="个人注册核验码" value={qr} size={512} marginSize={4} style={{ width: 156, height: 156 }} /> :
        <span className={`registration-symbol ${status.color || ''}`}>{waiting ? <MobileOutlined /> :
          attempt.status === 'succeeded' ? <CheckCircleOutlined /> : attempt.status === 'processing' ? <ClockCircleOutlined /> : <ExclamationCircleOutlined />}</span>}
      <div>
        <h2>{title}</h2>
        <p className="subtle">{waiting && direct && now >= deadline ? '核验时间已过，请刷新进度核实微信结果。' : outcomeMessage(attempt)}</p>
        {waiting && direct && deadline > 0 && <p><Typography.Text type="warning">核验截止 <RegistrationTime value={attempt.expires_at} /></Typography.Text></p>}
        {attempt.appid && <p>AppID <Typography.Text className="registration-id" copyable>{attempt.appid}</Typography.Text></p>}
        {attempt.appid && <p>微信认证 <Tag color={attempt.verification === 'verified' ? 'success' : undefined}>{verification}</Tag></p>}
        <div className="registration-actions">
          {qr && <Button type="primary" icon={<DownloadOutlined />} onClick={download}>下载核验码</Button>}
          {children}
        </div>
      </div>
    </div>
    <section className="registration-meta">
      <div><h3>办理信息</h3><Button size="small" type="link" onClick={() => setEventsOpen(true)}>操作记录</Button></div>
      <dl>
        <dt>注册编号</dt><dd><Typography.Text className="registration-id" copyable>{attempt.id}</Typography.Text></dd>
        <dt>{modes[attempt.kind].subject}</dt><dd>{attempt.source_name}
          {attempt.source_appid && <div className="registration-id">{attempt.source_appid}</div>}</dd>
        <dt>发起人</dt><dd>{attempt.actor_name || '—'}</dd>
        <dt>发起时间</dt><dd><RegistrationTime value={attempt.created_at} /></dd>
        <dt>工作空间</dt><dd>{workspaceName}</dd>
      </dl>
    </section>
    <Modal centered open={eventsOpen} title={`操作记录 · ${attempt.id}`} footer={null} onCancel={() => setEventsOpen(false)}>
      {attempt.events?.length ? attempt.events.map((event, i) => <p key={i} className="registration-note">
        <span className="subtle"><RegistrationTime value={event.created_at} /> {event.actor_name}</span><br />{event.message}
      </p>) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无操作记录" />}
    </Modal>
  </div>
}

function RegistrationDetails({ workspace, attemptId, accounts, callback, onChanged, choose }: {
  workspace: WorkspaceDetail; attemptId: string; accounts: WeChatAccount[]; callback?: RegistrationReturn
  onChanged: () => void; choose: (kind?: RegistrationKind) => void
}) {
  const tid = workspace.tenant_id
  const path = `${registrationAttemptsPath(tid)}/${encodeURIComponent(attemptId)}` as const
  const [read, reload] = useRequest<RegistrationAttempt>(path, { keepData: true })
  const [error, setError] = useState('')
  const [confirmationError, setConfirmationError] = useState('')
  const [busy, setBusy] = useState(false)
  const [refreshed, setRefreshed] = useState('')
  const [cancelOpen, setCancelOpen] = useState(false)
  const [authorize, setAuthorize] = useState(false)
  const [retry, setRetry] = useState(0)
  const [confirmation, setConfirmation] = useState<'pending' | 'failed' | 'done'>('pending')
  const attempt = read.status === 'success' ? read.data : undefined
  const resume = !callback && attempt?.can_resume && attempt.kind === 'official'
  const confirming = !!(callback || resume) && confirmation === 'pending' && (!attempt || attempt.status === 'awaiting_confirmation')
  const pending = attempt && registrationPending(attempt)
  const canAuthorize = workspace.permissions.includes('authorizer.authorize')

  useEffect(() => {
    if (!callback && !resume) return
    let active = true
    const request = callback ? confirmRegistration(callback, retry > 0)
      : api<RegistrationAttempt>(`${path}/resume`, { method: 'POST' })
    void request.then(() => {
      if (active) {
        setConfirmation('done')
        reload()
      }
    }, cause => {
      if (active) {
        setConfirmation('failed')
        setConfirmationError(errorText(cause))
      }
    })
    return () => { active = false }
  }, [callback, path, resume, retry, reload])

  useEffect(() => {
    if (!pending || confirming || busy || read.status !== 'success' || read.refreshing) return
    const timer = window.setTimeout(reload, 3000)
    return () => window.clearTimeout(timer)
  }, [pending, read, confirming, busy, reload])

  const status = attempt?.status
  const appid = attempt?.appid
  useEffect(() => {
    if (status) onChanged()
    if (status === 'partial') return watchAuthorization(tid, id => { if (id === appid) reload() })
  }, [status, appid, tid, reload, onChanged])
  useEffect(() => {
    if (attempt?.status === 'succeeded') announceRegistration(tid, attempt)
  }, [attempt, tid])

  async function update(action: 'cancel' | 'refresh') {
    setBusy(true)
    setError('')
    try {
      await api<RegistrationAttempt>(`${path}/${action}`, { method: 'POST' })
      setCancelOpen(false)
      if (action === 'refresh') setRefreshed(new Date().toLocaleTimeString('zh-CN', { hour12: false }))
      reload()
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === 403) reload()
      setError(errorText(cause))
    } finally {
      setBusy(false)
    }
  }

  if (read.status === 'error') return <RequestError error={read.error} retry={reload} />
  if (!attempt) return <Loading />
  const restart = status === 'failed' || status === 'expired' || status === 'cancelled'
  const account = status === 'succeeded' ? accounts.find(item => item.appid === appid) : undefined
  const needsAuth = status === 'partial' && attempt.recovery === 'authorize_existing'
  const canCancel = attempt.kind === 'official' && status === 'awaiting_confirmation' && !confirming && !resume
  return <>
    <FlowHeading kind={attempt.kind} back={() => choose()} />
    <section className="panel registration-flow">
      <RegistrationSteps attempt={attempt} confirming={confirming} />
      <RegistrationOutcome attempt={attempt} workspaceName={workspace.name}>
        {confirming ? <span role="status">正在提交微信确认…</span> : <>
          {canCancel && <Button disabled={busy} onClick={() => { setCancelOpen(true); setError('') }}>取消本次注册</Button>}
          {restart && <Button type="primary" onClick={() => choose(attempt.kind)}>重新发起</Button>}
          {needsAuth && appid && (canAuthorize ?
            <Button type="primary" onClick={() => setAuthorize(true)}>补充授权</Button> :
            <span className="subtle">请有账号授权权限的成员在本工作空间办理。</span>)}
          {account && <Button type="primary" href={authorizerPath(tid, account.appid)}>查看小程序</Button>}
          {account?.auth_status === 1 && (workspace.role === 'owner' || workspace.permissions.includes('mp.filing.manage')) &&
            <Button href={`${authorizerPath(tid, account.appid)}/filing`}>认证与备案</Button>}
          {!restart && status !== 'succeeded' && <Button icon={<ReloadOutlined />} loading={busy && !cancelOpen}
            onClick={() => void update('refresh')}>刷新进度</Button>}
          {callback && <Button onClick={() => window.close()}>关闭本页</Button>}
          {refreshed && !busy && !error && <span className="subtle" role="status">已刷新 · {refreshed}</span>}
        </>}
      </RegistrationOutcome>
      {!cancelOpen && error && <Alert type="error" showIcon className="registration-note" title={error} />}
      {(callback || resume) && confirmation === 'failed' && status === 'awaiting_confirmation' &&
        <Alert type="warning" showIcon className="registration-note" title={confirmationError}
          action={<Button size="small" onClick={() => {
            setConfirmation('pending')
            setRetry(count => count + 1)
          }}>恢复确认</Button>} />}
    </section>
    {needsAuth && canAuthorize && authorize && appid && <AuthorizationDialog workspace={workspace} account={null}
      registration={{ id: attempt.id, appid }} onClose={() => setAuthorize(false)} />}
    <Modal centered title="取消本次注册？" open={cancelOpen && canCancel}
      onCancel={() => { if (!busy) { setCancelOpen(false); setError('') } }} onOk={() => void update('cancel')}
      cancelText="继续等待" okText="取消注册" okButtonProps={{ danger: true }} confirmLoading={busy}>
      <p>取消后，本次微信确认链接将失效。微信已开始处理时，本次注册将继续。</p>
      {error && <Alert type="error" showIcon title={error} className="registration-note" />}
    </Modal>
  </>
}

function FlowHeading({ kind, back }: { kind: RegistrationKind; back: () => void }) {
  return <header className="page-heading">
    <Space><Button type="text" aria-label="返回注册首页" icon={<ArrowLeftOutlined />} onClick={back} /><h1>{modes[kind].title}</h1></Space>
    <Button icon={<PlusOutlined />} type="link" onClick={back}>发起其他注册</Button>
  </header>
}

const statuses = [
  ['awaiting_confirmation', '等待核验'], ['processing', '注册中'], ['authorize_existing', '待授权'], ['contact_platform', '待核对归属'],
  ['succeeded', '已加入'], ['unknown', '结果待确认'], ['failed', '注册失败'], ['expired', '已过期'], ['cancelled', '已取消'],
]
const emptyFilters = { keyword: '', kind: '', status: '' }

export function MiniProgramRegistrationPage({ workspace, actor, accounts, callback }: {
  workspace: WorkspaceDetail; actor: Account; accounts: WeChatAccount[]; callback?: RegistrationReturn
}) {
  const tid = workspace.tenant_id
  const { attemptId } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const kind = location.state?.registrationKind as RegistrationKind | undefined
  const [filters, setFilters] = useState(emptyFilters)
  const [keyword, setKeyword] = useState('')
  const [page, setPage] = useState(1)
  const [history, reloadHistory] = useRequest<RegistrationPageData>(registrationHistoryPath(tid, page, filters), { keepData: true })
  const matched = callback?.tid === tid && callback.id === attemptId ? callback : undefined
  const total = history.status === 'success' ? history.data.total : 0

  useEffect(() => { window.scrollTo(0, 0) }, [attemptId, kind])
  useEffect(() => watchAuthorization(tid, reloadHistory), [reloadHistory, tid])
  useEffect(() => {
    if (history.status !== 'success' || history.refreshing || !history.data.items.some(registrationPending)) return
    const timer = window.setTimeout(reloadHistory, 8000)
    return () => window.clearTimeout(timer)
  }, [history, reloadHistory])

  function choose(registrationKind?: RegistrationKind) {
    void navigate(registrationPagePath(tid), { state: { registrationKind } })
  }

  function filter(next: Partial<typeof emptyFilters>) {
    setFilters({ ...filters, ...next })
    setPage(1)
  }

  function onStarted(attempt: RegistrationAttempt) {
    filter(emptyFilters)
    setKeyword('')
    reloadHistory()
    void navigate(registrationResultPath(tid, attempt.id), { replace: true })
  }

  return <div className="registration-page">
    {attemptId ? <RegistrationDetails key={attemptId} workspace={workspace} attemptId={attemptId} accounts={accounts}
      callback={matched} onChanged={reloadHistory} choose={choose} /> : kind ? <>
      <FlowHeading kind={kind} back={() => choose()} />
      <section className="panel registration-flow">
        <RegistrationSteps kind={kind} />
        <RegistrationForm key={kind} kind={kind} workspace={workspace} actor={actor} cancel={() => choose()} onStarted={onStarted} />
      </section>
    </> : <>
      <header className="page-heading"><div><h1>注册小程序</h1>
        <p className="subtle">选择注册方式，新小程序将加入「{workspace.name}」工作空间。</p></div></header>
      <RegistrationChoices choose={choose} />
    </>}
    <section className="registration-records" aria-labelledby="registration-records-title">
      <div className="registration-records-heading">
        <h2 id="registration-records-title">注册记录 <span className="subtle">{total} 条</span></h2>
        <Space>
          <Input.Search allowClear aria-label="搜索注册记录" placeholder="搜索主体、AppID 或编号" value={keyword}
            onChange={event => setKeyword(event.target.value)} onSearch={value => filter({ keyword: value })} />
          <Select aria-label="注册方式" value={filters.kind} onChange={value => filter({ kind: value })} style={{ width: 148 }}
            options={[{ label: '全部方式', value: '' }, ...registrationKinds.map(value => ({ value, label: modes[value].title }))]} />
          <Select aria-label="注册状态" value={filters.status} onChange={value => filter({ status: value })} style={{ width: 128 }}
            options={[{ label: '全部状态', value: '' }, ...statuses.map(([value, label]) => ({ value, label }))]} />
        </Space>
      </div>
      <Table<RegistrationAttempt> className="table-panel" size="small" rowKey="id" loading={history.status === 'loading'}
        dataSource={history.status === 'success' ? history.data.items : []}
        locale={{ emptyText: history.status === 'error' ? <RequestError error={history.error} retry={reloadHistory} /> :
          history.status === 'loading' ? ' ' : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={Object.values(filters).some(Boolean) ? <>没有匹配的注册记录
              <Button type="link" onClick={() => { filter(emptyFilters); setKeyword('') }}>清空筛选</Button></> : '还没有注册记录'} /> }}
        rowClassName={row => row.id === attemptId ? 'registration-record-current' : ''}
        pagination={{ current: page, pageSize: registrationPageSize, total, onChange: setPage, showSizeChanger: false }} columns={[
          { title: '序号', width: 54, render: (_, __, i) => (page - 1) * registrationPageSize + i + 1 },
          { title: '注册主体 / 来源', key: 'source', render: (_, row) => <span className="account-label">
            <strong>{row.source_name || row.source_appid || modes[row.kind].subject}</strong>
            <span className="account-appid registration-id">{row.appid || row.id}</span></span> },
          { title: '注册方式', dataIndex: 'kind', render: (value: RegistrationKind) => modes[value].title },
          { title: '当前进度', key: 'status', render: (_, row) => {
            const state = attemptStatus(row)
            return <Tag color={state.color}>{state.label}</Tag>
          } },
          { title: '发起人', dataIndex: 'actor_name', render: value => value || '—' },
          { title: '发起时间', dataIndex: 'created_at', render: (value: string) => <RegistrationTime value={value} /> },
          { title: '操作', key: 'actions', render: (_, row) => <Link to={registrationResultPath(tid, row.id)}
            aria-current={row.id === attemptId ? 'true' : undefined}>{row.id === attemptId ? '正在查看' :
              registrationPending(row) ? '查看进度' : row.status === 'failed' ? '查看原因' : '查看详情'}</Link> },
        ]} />
    </section>
  </div>
}
