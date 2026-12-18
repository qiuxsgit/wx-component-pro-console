import { ExportOutlined, PlusOutlined } from '@ant-design/icons'
import { Alert, Button, Checkbox, Empty, Input, Modal, Radio, Steps, Table, Tag, Typography, type StepsProps } from 'antd'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api, ApiError, errorText } from '../lib/api'
import { watchAuthorization } from '../lib/authorization'
import {
  announceRegistration, confirmRegistration, registrationAttemptsPath, registrationPagePath, registrationPending, registrationResultPath,
  type RegistrationAttempt, type RegistrationConflict, type RegistrationPageData, type RegistrationReturn, type RegistrationSource, type RegistrationStart,
} from '../lib/miniProgramRegistration'
import { authorizerPath, workspacePath, type WeChatAccount, type WorkspaceDetail } from '../lib/model'
import { useRequest } from '../lib/useRequest'
import { Loading, RequestError } from '../ui'

const registerStatus: Record<RegistrationAttempt['status'], { label: string; color?: string }> = {
  awaiting_confirmation: { label: '等待微信确认', color: 'processing' },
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
    case 'awaiting_confirmation': return '请在微信公众平台的页面扫码确认。如果已关闭微信页面，可以取消本次注册后重新发起。'
    case 'processing': return attempt.appid ? '小程序已注册，平台正在处理授权和归属。' : '微信正在处理本次注册。可以稍后从注册记录查看结果。'
    case 'succeeded': return '小程序注册成功，并在注册时加入了当前工作空间。'
    case 'partial': return attempt.recovery === 'contact_platform'
      ? '小程序已注册，平台已取得授权。请联系平台并提供 AppID，以核对工作空间归属。'
      : '小程序已注册。请联系新小程序管理员，在当前工作空间通过「添加微信账号」为小程序授权。'
    case 'failed': return attempt.message || '微信未完成本次注册，可以重新发起。'
    case 'expired': return '本次确认链接已过期，请重新发起。'
    case 'cancelled': return '本次注册已取消。'
    case 'unknown': return '请先到来源公众号后台的「小程序管理」核对。仍无法确认时，请联系平台并提供注册编号。'
  }
}

type Step = NonNullable<StepsProps['items']>[number]
const notStarted: Step = { content: '未开始', status: 'wait' }
const confirmed: Step = { content: '已确认', status: 'finish' }
const registered: Step = { content: '注册成功', status: 'finish' }

function attemptSteps(attempt: RegistrationAttempt | undefined, confirming: boolean): Step[] {
  if (!attempt) return [{ content: '待选择', status: 'process' }, notStarted, notStarted, notStarted]
  const selected: Step = { content: '已选择', status: 'finish' }
  switch (attempt.status) {
    case 'awaiting_confirmation': return [selected, { content: confirming ? '正在提交确认' : '等待扫码', status: 'process' }, notStarted, notStarted]
    case 'processing': return attempt.appid
      ? [selected, confirmed, registered, { content: '正在处理', status: 'process' }]
      : [selected, confirmed, { content: '微信处理中', status: 'process' }, notStarted]
    case 'succeeded': return [selected, confirmed, registered, { content: '已加入', status: 'finish' }]
    case 'partial': return [selected, confirmed, registered, { content: attemptStatus(attempt).label, status: 'wait', className: 'registration-step-warning' }]
    case 'failed': return [selected, confirmed, { content: '注册失败', status: 'error' }, notStarted]
    case 'unknown': return [selected, confirmed, { content: '结果待确认', status: 'wait', className: 'registration-step-warning' }, notStarted]
    case 'expired': return [selected, { content: '已过期', status: 'wait', className: 'registration-step-warning' }, notStarted, notStarted]
    case 'cancelled': return [selected, { content: '已取消', status: 'wait' }, notStarted, notStarted]
  }
}

const stepTitles = ['选择来源账号', '微信扫码确认', '小程序注册', '加入工作空间']

export function RegistrationSteps({ attempt, confirming = false }: { attempt?: RegistrationAttempt; confirming?: boolean }) {
  const steps = attemptSteps(attempt, confirming)
  return <Steps className="registration-steps" responsive={false} size="small" current={steps.findIndex(step => step.status === 'process')}
    styles={{ item: { flex: 1 } }} items={stepTitles.map((title, index) => ({ title, ...steps[index] }))} />
}

const registrationDate = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'short', timeStyle: 'short', hourCycle: 'h23' })

function RegistrationTime({ value }: { value: string }) {
  return <time dateTime={value}>{registrationDate.format(new Date(value))}</time>
}

export function RegistrationOutcome({ attempt }: { attempt: RegistrationAttempt }) {
  const verification = attempt.verification === 'verified' ? '已认证' : attempt.verification === 'unverified' ? '未认证' : '待确认'
  return <div aria-live="polite">
    <h3>{attemptStatus(attempt).label}</h3>
    <p className="subtle">{outcomeMessage(attempt)}</p>
    <dl className="registration-outcome">
      <div><dt>来源账号</dt><dd>{attempt.source_name && `${attempt.source_name} · `}<span className="registration-id">{attempt.source_appid}</span></dd></div>
      <div><dt>发起时间</dt><dd><RegistrationTime value={attempt.created_at} /></dd></div>
      <div><dt>注册编号</dt><dd><Typography.Text className="registration-id" copyable>{attempt.id}</Typography.Text></dd></div>
      {attempt.appid && <>
        <div><dt>小程序 AppID</dt><dd><Typography.Text className="registration-id" copyable>{attempt.appid}</Typography.Text></dd></div>
        <div><dt>微信认证</dt><dd><Tag color={attempt.verification === 'verified' ? 'success' : undefined}>{verification}</Tag></dd></div>
      </>}
    </dl>
  </div>
}

function RegistrationSourcePicker({ workspace, onStarted }: {
  workspace: WorkspaceDetail
  onStarted: (attempt: RegistrationAttempt) => void
}) {
  const tid = workspace.tenant_id
  const [search, setSearch] = useState('')
  const [source, setSource] = useState('')
  const [conflict, setConflict] = useState<RegistrationConflict>()
  const [ack, setAck] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pending = useRef<{ tab: Window; controller: AbortController }>(undefined)
  const [sources, reloadSources] = useRequest<{ items: RegistrationSource[] }>(
    `${workspacePath(tid)}/mini-program-registration-sources`)

  useEffect(() => () => {
    pending.current?.controller.abort()
    pending.current?.tab.close()
  }, [])

  async function start() {
    if (!source || pending.current || busy) return
    setError('')
    const tab = window.open('', '_blank')
    if (!tab) {
      setError('浏览器阻止了新标签页。请允许弹出窗口后重试。')
      return
    }
    tab.opener = null
    const controller = new AbortController()
    pending.current = { tab, controller }
    setBusy(true)
    try {
      const result = await api<RegistrationStart>(registrationAttemptsPath(tid), {
        method: 'POST', signal: controller.signal,
        body: { source_appid: source, return_origin: window.location.origin,
          ...(ack && conflict?.kind === 'review_required' ? { acknowledge_attempt_id: conflict.attempt_id } : {}) },
      })
      if (controller.signal.aborted) return
      if ('conflict' in result) {
        tab.close()
        setConflict(result.conflict)
        setAck(false)
        return
      }
      if (!tab.closed) tab.location.replace(result.url)
      pending.current = undefined
      onStarted(result.attempt)
    } catch (cause) {
      if (!controller.signal.aborted) {
        tab.close()
        setError(errorText(cause))
        if (cause instanceof ApiError && cause.code === 422) {
          setSource('')
          setConflict(undefined)
          setAck(false)
          reloadSources()
        }
      }
    } finally {
      if (!controller.signal.aborted) {
        pending.current = undefined
        setBusy(false)
      }
    }
  }

  const query = search.trim().toLowerCase()
  const visible = sources.status === 'success' ? sources.data.items.filter(item =>
    item.nick_name.toLowerCase().includes(query) || item.appid.toLowerCase().includes(query)) : []
  return <div className="registration-step-content registration-picker">
    {sources.status === 'loading' && <Loading />}
    {sources.status === 'error' && <RequestError error={sources.error} retry={reloadSources} />}
    {sources.status === 'success' && (sources.data.items.length ? <>
      <label className="registration-label" htmlFor="registration-source-search">公众号或服务号</label>
      <Input id="registration-source-search" autoFocus allowClear placeholder="搜索名称或 AppID" value={search} disabled={busy}
        onChange={event => setSearch(event.target.value)} />
      <div className="registration-options">
        {visible.length ? <Radio.Group value={source} disabled={busy} aria-label="可用公众号或服务号"
          onChange={event => { setSource(event.target.value); setConflict(undefined); setAck(false); setError('') }}>
          {visible.map(item => <Radio key={item.appid} value={item.appid}>
            <strong>{item.nick_name || item.appid}</strong>
            <span className="subtle">{item.service_type === 2 ? '服务号' : '公众号'} · {item.appid}</span>
          </Radio>)}
        </Radio.Group> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="没有匹配的公众号或服务号" />}
      </div>
      <p className="subtle registration-note">请由所选账号的管理员在微信中扫码确认。新注册的小程序默认未认证。</p>
    </> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={<>当前工作空间没有可用于注册的公众号或服务号。<br />
      请先授权已认证且开通「快速注册小程序」权限的账号。</>} />)}
    {conflict?.kind === 'review_required' && <Alert type="warning" showIcon className="registration-note"
      title={`这个主体还有一笔待核对的注册。请先到来源公众号后台核对，联系平台时可提供尝试编号 ${conflict.attempt_id}。`}
      description={<Checkbox checked={ack} onChange={event => setAck(event.target.checked)}>我已核对上一笔注册结果</Checkbox>} />}
    {conflict?.kind === 'active' && <Alert type="warning" showIcon className="registration-note"
      title={conflict.own_attempt ? '你已为这个主体发起注册。' : '这个主体已有一笔注册在进行。请联系发起人。'}
      description={conflict.own_attempt ? <Link to={registrationResultPath(tid, conflict.attempt_id)}>查看进度</Link>
        : <Button type="link" size="small" loading={busy} onClick={() => void start()}>重新检查</Button>} />}
    {error && <Alert type="error" showIcon title={error} className="registration-note" />}
    {sources.status === 'success' && sources.data.items.length > 0 && <div className="registration-actions">
      <Button type="primary" icon={<ExportOutlined aria-hidden />} iconPlacement="end" loading={busy}
        disabled={!visible.some(item => item.appid === source) || conflict?.kind === 'active' || (conflict?.kind === 'review_required' && !ack)}
        onClick={() => void start()}>前往微信确认</Button>
    </div>}
  </div>
}

function RegistrationDetails({ tid, attemptId, accounts, callback, onChanged }: {
  tid: string; attemptId: string; accounts: WeChatAccount[]; callback?: RegistrationReturn; onChanged: () => void
}) {
  const navigate = useNavigate()
  const [read, reload] = useRequest<RegistrationAttempt>(`${registrationAttemptsPath(tid)}/${encodeURIComponent(attemptId)}`, { keepData: true })
  const [actionResult, setActionResult] = useState<RegistrationAttempt>()
  const [confirmationError, setConfirmationError] = useState(false)
  const [confirmationRetries, setConfirmationRetries] = useState(0)
  const [cancelOpen, setCancelOpen] = useState(false)
  const [cancelBusy, setCancelBusy] = useState(false)
  const [cancelError, setCancelError] = useState('')
  const [closing, setClosing] = useState(false)
  const lastResult = useRef<RegistrationAttempt>(undefined)
  const loaded = read.status === 'success' ? read.data : undefined
  // A read started before a mutation may still report the earlier pending status.
  const attempt = actionResult && (!loaded || (loaded.status === 'awaiting_confirmation' && actionResult.status !== loaded.status) ||
    (loaded.status === 'processing' && !registrationPending(actionResult))) ? actionResult : loaded
  const confirming = Boolean(callback && !confirmationError && !actionResult && (!attempt || attempt.status === 'awaiting_confirmation'))

  useEffect(() => {
    if (!callback) return
    let active = true
    void confirmRegistration(callback, confirmationRetries > 0).then(result => {
      if (active) setActionResult(result)
    }, () => {
      if (active) setConfirmationError(true)
    }).finally(() => { if (active) reload() })
    return () => { active = false }
  }, [callback, confirmationRetries, reload])

  useEffect(() => {
    if (read.status !== 'success' || !attempt || !registrationPending(attempt)) return
    const timer = window.setTimeout(reload, 2000)
    return () => window.clearTimeout(timer)
  }, [attempt, read, reload])

  useEffect(() => {
    if (!attempt) return
    const previous = lastResult.current
    lastResult.current = attempt
    if (previous?.status === attempt.status && previous.appid === attempt.appid && previous.recovery === attempt.recovery) return
    onChanged()
    if (attempt.status === 'succeeded') announceRegistration(tid, attempt)
  }, [attempt, onChanged, tid])

  useEffect(() => {
    if (attempt?.status !== 'partial') return
    return watchAuthorization(tid, appid => { if (appid === attempt.appid) reload() })
  }, [attempt?.appid, attempt?.status, reload, tid])

  async function cancel() {
    setCancelBusy(true)
    setCancelError('')
    try {
      const result = await api<RegistrationAttempt>(`${registrationAttemptsPath(tid)}/${encodeURIComponent(attemptId)}/cancel`, { method: 'POST' })
      setActionResult(result)
      setCancelOpen(false)
      reload()
    } catch (cause) { setCancelError(errorText(cause)) } finally { setCancelBusy(false) }
  }

  const canRestart = attempt?.status === 'failed' || attempt?.status === 'expired' || attempt?.status === 'cancelled'
  const account = attempt?.status === 'succeeded' ? accounts.find(item => item.appid === attempt.appid) : undefined
  return <>
    {attempt && <RegistrationSteps attempt={attempt} confirming={confirming} />}
    <div className="registration-step-content">
      {confirming && <p role="status" className="registration-note">正在提交微信确认…</p>}
      {!attempt && read.status === 'loading' && <Loading />}
      {read.status === 'error' && <RequestError error={read.error} retry={reload} />}
      {attempt && <RegistrationOutcome attempt={attempt} />}
      {confirmationError && (!attempt || attempt.status === 'awaiting_confirmation') && <Alert type="warning" showIcon className="registration-note"
        title="暂时无法提交微信确认，稍后可以重新确认。" action={<Button size="small" onClick={() => {
          setConfirmationError(false)
          setConfirmationRetries(count => count + 1)
        }}>恢复确认</Button>} />}
      {closing && <p className="subtle registration-note">请关闭当前标签页，或返回原来的工作台标签页。</p>}
      <div className="registration-actions">
        {attempt?.status === 'awaiting_confirmation' && !confirming && <Button onClick={() => {
          setCancelError('')
          setCancelOpen(true)
        }}>取消本次注册</Button>}
        {canRestart && <Button onClick={() => void navigate(registrationPagePath(tid))}>重新发起</Button>}
        {callback && <Button onClick={() => { window.close(); setClosing(true) }}>关闭本页</Button>}
        {account && <Button type="primary" href={authorizerPath(tid, account.appid)}>查看小程序</Button>}
      </div>
    </div>
    <Modal centered title="取消本次注册？" open={cancelOpen} onCancel={() => { if (!cancelBusy) setCancelOpen(false) }} onOk={() => void cancel()}
      cancelText="继续等待" okText="取消注册" confirmLoading={cancelBusy}>
      <p>取消后，本次微信确认链接将失效。微信已开始处理时，本次注册将继续。</p>
      {cancelError && <Alert type="error" showIcon title={cancelError} className="registration-note" />}
    </Modal>
  </>
}

const pageSize = 10

export function MiniProgramRegistrationPage({ workspace, accounts, callback }: {
  workspace: WorkspaceDetail; accounts: WeChatAccount[]; callback?: RegistrationReturn
}) {
  const { tenant_id: tid } = workspace
  const { attemptId } = useParams()
  const navigate = useNavigate()
  const heading = useRef<HTMLHeadingElement>(null)
  const [{ page, previousTotal }, setPagination] = useState({ page: 1, previousTotal: 0 })
  const [history, reloadHistory] = useRequest<RegistrationPageData>(
    `${registrationAttemptsPath(tid)}?limit=${pageSize}&offset=${(page - 1) * pageSize}`, { keepData: true })
  const matched = callback?.tid === tid && callback.id === attemptId ? callback : undefined
  const total = history.status === 'success' ? history.data.total : previousTotal

  useEffect(() => {
    if (!attemptId) return
    window.scrollTo(0, 0)
    heading.current?.focus({ preventScroll: true })
  }, [attemptId])
  useEffect(() => watchAuthorization(tid, reloadHistory), [reloadHistory, tid])
  useEffect(() => {
    if (history.status !== 'success' || !history.data.items.some(registrationPending)) return
    const timer = window.setTimeout(reloadHistory, 5000)
    return () => window.clearTimeout(timer)
  }, [history, reloadHistory])

  function onStarted(attempt: RegistrationAttempt) {
    setPagination({ page: 1, previousTotal: total })
    reloadHistory()
    void navigate(registrationResultPath(tid, attempt.id))
  }

  return <div className="registration-page">
    <header className="page-heading"><div><h1>注册小程序</h1>
      <p className="subtle">复用已授权的公众号或服务号主体，新小程序将加入「{workspace.name}」。</p></div>
      {attemptId && <Button type="primary" icon={<PlusOutlined aria-hidden />}
        onClick={() => void navigate(registrationPagePath(tid))}>发起注册</Button>}
    </header>
    <section className="panel registration-flow" aria-labelledby="registration-flow-title">
      <h2 ref={heading} id="registration-flow-title" tabIndex={-1}>注册流程</h2>
      {attemptId ? <RegistrationDetails key={attemptId} tid={tid} attemptId={attemptId} accounts={accounts} callback={matched} onChanged={reloadHistory} /> :
        <><RegistrationSteps /><RegistrationSourcePicker workspace={workspace} onStarted={onStarted} /></>}
    </section>
    <section className="table-panel registration-records" aria-labelledby="registration-records-title">
      <div className="registration-records-heading"><h2 id="registration-records-title">注册记录</h2>
        <span className="subtle">我在当前工作空间发起的注册</span></div>
      <Table<RegistrationAttempt> size="small" rowKey="id" loading={history.status === 'loading'}
        dataSource={history.status === 'success' ? history.data.items : []}
        locale={{ emptyText: history.status === 'error' ? <RequestError error={history.error} retry={reloadHistory} /> :
          history.status === 'loading' ? ' ' : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有注册记录" /> }}
        rowClassName={row => row.id === attemptId ? 'registration-record-current' : ''}
        pagination={{ current: page, pageSize, total, onChange: next => setPagination({ page: next, previousTotal: total }),
          showSizeChanger: false, showTotal: count => `共 ${count} 条` }} columns={[
            { title: '序号', width: 60, render: (_, __, i) => (page - 1) * pageSize + i + 1 },
            { title: '发起时间', dataIndex: 'created_at', render: (value: string) => <RegistrationTime value={value} /> },
            { title: '来源账号', key: 'source', render: (_, row) => <span className="account-label">
              <strong>{row.source_name || '公众号或服务号'}</strong><span className="account-appid registration-id">{row.source_appid}</span></span> },
            { title: '当前状态', key: 'status', render: (_, row) => {
              const state = attemptStatus(row)
              return <Tag color={state.color}>{state.label}</Tag>
            } },
            { title: '小程序 AppID', dataIndex: 'appid', render: (appid?: string) => appid ?
              <Typography.Text className="registration-id" copyable>{appid}</Typography.Text> : '—' },
            { title: '操作', key: 'actions', render: (_, row) => <Link to={registrationResultPath(tid, row.id)}
              aria-current={row.id === attemptId ? 'true' : undefined}>{row.id === attemptId ? '正在查看' : '查看'}</Link> },
        ]} />
    </section>
  </div>
}
