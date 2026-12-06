import { ExportOutlined } from '@ant-design/icons'
import { Alert, Button, Checkbox, Empty, Input, Radio, Tag, Typography } from 'antd'
import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api, ApiError, errorText } from '../lib/api'
import {
  announceRegistration, confirmRegistration, registrationAttemptsPath, registrationPending, registrationResultPath,
  type RegistrationAttempt, type RegistrationConflict, type RegistrationReturn, type RegistrationSource, type RegistrationStart,
} from '../lib/miniProgramRegistration'
import { authorizerPath, workspaceHome, workspacePath, type WorkspaceDetail } from '../lib/model'
import { useRequest } from '../lib/useRequest'
import { Loading, PageHeading, RequestError } from '../ui'

const registerStatus: Record<RegistrationAttempt['status'], string> = {
  awaiting_confirmation: '等待扫码确认',
  processing: '处理中',
  succeeded: '已注册',
  partial: '已注册',
  failed: '注册失败',
  expired: '已过期',
  cancelled: '已取消',
  unknown: '结果待确认',
}

function outcomeTitle(attempt: RegistrationAttempt) {
  if (attempt.status === 'awaiting_confirmation') return '等待微信确认'
  if (attempt.status === 'processing') return '正在注册小程序'
  return '小程序注册结果'
}

function outcomeMessage(attempt: RegistrationAttempt) {
  switch (attempt.status) {
    case 'awaiting_confirmation': return '请在微信公众平台的页面扫码确认。如果关闭了微信页面，可以取消本次注册后重新发起。'
    case 'processing': return '微信正在处理本次请求。可以关闭弹窗，稍后回来查看。'
    case 'succeeded': return '小程序已显示在当前工作空间的微信账号侧栏。'
    case 'partial': return attempt.recovery === 'contact_platform'
      ? '平台已取得授权，归属还未完成。请联系平台并提供 AppID。'
      : '请联系新小程序管理员，在本空间通过「添加微信账号」为已有小程序授权。'
    case 'failed': return attempt.message || '微信未完成本次注册，可以重新发起。'
    case 'expired': return '本次确认链接已过期，请重新发起。'
    case 'cancelled': return '本次注册已取消。'
    case 'unknown': return `请先到来源公众号后台的「小程序管理」核对。仍无法确认时，请联系平台并提供尝试编号 ${attempt.id}。`
  }
}

export function RegistrationOutcome({ attempt }: { attempt: RegistrationAttempt }) {
  const registered = attempt.status === 'succeeded' || attempt.status === 'partial'
  const authorization = attempt.status === 'succeeded' ? '已加入工作空间' : attempt.status === 'partial' ? '待处理'
    : registrationPending(attempt) || attempt.status === 'unknown' ? '待确认' : '未开始'
  return <div aria-live="polite">
    <p className="subtle registration-source">{attempt.source_name && `${attempt.source_name} · `}{attempt.source_appid}</p>
    <dl className="registration-outcome">
      <div><dt>注册结果</dt><dd><Tag color={registered ? 'success' : attempt.status === 'failed' ? 'error' : undefined}>{registerStatus[attempt.status]}</Tag></dd></div>
      <div><dt>平台授权</dt><dd><Tag color={attempt.status === 'succeeded' ? 'success' : attempt.status === 'partial' ? 'warning' : undefined}>{authorization}</Tag></dd></div>
      <div><dt>微信认证</dt><dd><Tag color={attempt.verification === 'verified' ? 'success' : undefined}>
        {attempt.verification === 'verified' ? '已认证' : attempt.verification === 'unverified' ? '未认证' : '待确认'}</Tag></dd></div>
      {attempt.appid && <div><dt>小程序 AppID</dt><dd><Typography.Text copyable>{attempt.appid}</Typography.Text></dd></div>}
    </dl>
    <p className="subtle registration-note">{outcomeMessage(attempt)}</p>
  </div>
}

function useRegistrationProgress(tid: string, id: string | undefined, enabled = true, announce = false) {
  const [read, reload] = useRequest<RegistrationAttempt>(id && enabled ? `${registrationAttemptsPath(tid)}/${id}` : null, { keepData: true })
  useEffect(() => {
    if (!enabled || read.status !== 'success') return
    if (registrationPending(read.data)) {
      const timer = window.setTimeout(reload, 2000)
      return () => window.clearTimeout(timer)
    }
    if (announce) announceRegistration(tid, read.data)
  }, [announce, enabled, read, reload, tid])
  return [read, reload] as const
}

export function MiniProgramRegistration({ workspace, initialAttempt, open, onTitle, onBack, onClose, onView }: {
  workspace: WorkspaceDetail
  initialAttempt: RegistrationAttempt | null
  open: boolean
  onTitle: (title: string) => void
  onBack: () => void
  onClose: () => void
  onView: (appid: string) => void
}) {
  const tid = workspace.tenant_id
  const [attempt, setAttempt] = useState(initialAttempt)
  const [search, setSearch] = useState('')
  const [source, setSource] = useState('')
  const [conflict, setConflict] = useState<RegistrationConflict>()
  const [ack, setAck] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pending = useRef<{ tab: Window; controller: AbortController }>(undefined)
  const [sources, reloadSources] = useRequest<{ items: RegistrationSource[] }>(
    open && !attempt ? `${workspacePath(tid)}/mini-program-registration-sources` : null)
  const [progress, reloadProgress] = useRegistrationProgress(tid, attempt?.id, open, true)
  const outcome = progress.status === 'success' ? progress.data : attempt

  useEffect(() => () => {
    pending.current?.controller.abort()
    pending.current?.tab.close()
  }, [open])
  useEffect(() => { onTitle(outcome ? outcomeTitle(outcome) : '注册小程序') }, [onTitle, outcome])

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
      setAttempt(result.attempt)
      if (!tab.closed) tab.location.replace(result.url)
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

  async function cancel(id: string) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const result = await api<RegistrationAttempt>(`${registrationAttemptsPath(tid)}/${id}/cancel`, { method: 'POST' })
      setAttempt(result)
      reloadProgress()
    } catch (cause) { setError(errorText(cause)) } finally { setBusy(false) }
  }

  function chooseAgain() {
    setAttempt(null)
    setConflict(undefined)
    setAck(false)
    setSource('')
    setSearch('')
    setError('')
  }

  if (outcome) return <>
    <RegistrationOutcome attempt={outcome} />
    {progress.status === 'error' && <RequestError error={progress.error} retry={reloadProgress} />}
    {error && <Alert type="error" title={error} showIcon />}
    <div className="registration-actions">
      {outcome.status === 'awaiting_confirmation' && <Button loading={busy} onClick={() => void cancel(outcome.id)}>取消本次注册</Button>}
      <Button onClick={onClose}>关闭</Button>
      {outcome.status === 'succeeded' && outcome.appid &&
        <Button type="primary" onClick={() => onView(outcome.appid!)}>查看小程序</Button>}
      {(['partial', 'unknown', 'failed', 'expired', 'cancelled'] as const).some(status => status === outcome.status) &&
        <Button onClick={chooseAgain}>{outcome.status === 'partial' || outcome.status === 'unknown' ? '注册另一个小程序' : '重新发起'}</Button>}
    </div>
  </>

  const query = search.trim().toLowerCase()
  const visible = sources.status === 'success' ? sources.data.items.filter(item =>
    item.nick_name.toLowerCase().includes(query) || item.appid.toLowerCase().includes(query)) : []
  return <>
    <p className="subtle registration-source">新小程序将加入「{workspace.name}」。</p>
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
      <p className="subtle registration-note">由所选账号的管理员在微信中扫码确认。新注册的小程序默认未认证。列表仅显示符合条件的已授权账号。</p>
    </> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={<>当前工作空间没有可用于注册的公众号或服务号。<br />
      请先授权已认证且开通「快速注册小程序」权限的账号。</>} />)}
    {conflict?.kind === 'review_required' && <Alert type="warning" showIcon className="registration-note"
      title={`这个主体还有一笔待核对的注册。请先到来源公众号后台核对，联系平台时可提供尝试编号 ${conflict.attempt_id}。`}
      description={<Checkbox checked={ack} onChange={event => setAck(event.target.checked)}>我已核对上一笔注册结果</Checkbox>} />}
    {conflict?.kind === 'active' && <Alert type="warning" showIcon className="registration-note"
      title={conflict.own_attempt ? '你已为这个主体发起注册。' : '这个主体已有一笔注册在进行。请联系发起人。'}
      description={conflict.own_attempt ? <Link to={registrationResultPath(tid, conflict.attempt_id)} onClick={onClose}>查看进度</Link>
        : <Button type="link" size="small" loading={busy} onClick={() => void start()}>重新检查</Button>} />}
    {error && <Alert type="error" showIcon title={error} className="registration-note" />}
    <div className="registration-actions">
      <Button onClick={onBack} disabled={busy}>返回</Button>
      <Button type="primary" icon={<ExportOutlined aria-hidden />} iconPlacement="end" loading={busy}
        disabled={!source || conflict?.kind === 'active' || (conflict?.kind === 'review_required' && !ack)}
        onClick={() => void start()}>前往微信确认</Button>
    </div>
  </>
}

export function MiniProgramRegistrationReturn({ workspace, callback }: { workspace: WorkspaceDetail; callback?: RegistrationReturn }) {
  const tid = workspace.tenant_id
  const { attemptId } = useParams()
  const matched = callback?.tid === tid && callback.id === attemptId ? callback : undefined
  const [read, reload] = useRegistrationProgress(tid, attemptId, true, true)
  const [confirmation, setConfirmation] = useState<{ result?: RegistrationAttempt; error?: unknown }>({})
  const [closing, setClosing] = useState(false)

  useEffect(() => {
    if (!matched) return
    let active = true
    void confirmRegistration(matched).then(result => {
      if (active) setConfirmation({ result })
    }, error => {
      if (active) setConfirmation({ error })
    }).finally(() => { if (active) reload() })
    return () => { active = false }
  }, [matched, reload])

  function retry() {
    if (!matched) return
    setConfirmation({})
    void confirmRegistration(matched, true).then(result => setConfirmation({ result }), error => setConfirmation({ error })).finally(reload)
  }

  const outcome = read.status === 'success' ? read.data : confirmation.result
  const waiting = matched && !confirmation.result && !confirmation.error && outcome?.status === 'awaiting_confirmation'
  const appid = outcome?.status === 'succeeded' ? outcome.appid : undefined
  return <section className="panel result-panel registration-return">
    <PageHeading title={waiting ? '正在提交微信确认' : outcome ? outcomeTitle(outcome) : '小程序注册结果'} />
    {!outcome && read.status === 'loading' && <Loading />}
    {read.status === 'error' && <RequestError error={read.error} retry={reload} />}
    {outcome && <RegistrationOutcome attempt={outcome} />}
    {!!confirmation.error && outcome?.status === 'awaiting_confirmation' && <Alert type="warning" showIcon
      title="暂时无法确认是否已提交，请查看进度后再试。" action={<Button size="small" onClick={retry}>恢复确认</Button>} />}
    {!matched && outcome?.status === 'awaiting_confirmation' && <p className="subtle">请返回微信原标签页完成确认，或回到工作台取消后重新发起。</p>}
    {closing && <p className="subtle">请关闭当前标签页，或返回原来的工作台标签页。</p>}
    <div className="registration-actions">
      <Link to={workspaceHome(tid)}>返回工作台</Link>
      <Button onClick={() => { window.close(); setClosing(true) }}>关闭本页</Button>
      {appid && <Button type="primary" href={authorizerPath(tid, appid)}>查看小程序</Button>}
    </div>
  </section>
}
