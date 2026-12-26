import { useEffect, useRef, useState } from 'react'
import { Alert, Button, Modal, Space, Steps, Table, Tag, Typography } from 'antd'
import { ArrowRightOutlined, AuditOutlined, FileDoneOutlined, FolderOpenOutlined, ReloadOutlined } from '@ant-design/icons'
import { Link } from 'react-router-dom'
import { api, ApiError, errorText, type ApiPath } from '../lib/api'
import { authorizerPath } from '../lib/model'
import { emptyForm, icpStates, kinds, missingStep, sms, stamp, states, type Draft, type Kind, type Overview, type Progress, type Wechat } from '../lib/mpFiling'
import { useRequest } from '../lib/useRequest'
import { Loading, RequestError } from '../ui'
import { libraryPath } from './MPMaterials'
import { MPFilingForm } from './MPFilingForm'

const verify = { waiting: '等待管理员核验', failed: '核验未通过，请重新核验', expired: '核验已过期，请重新核验', verified: '核验已通过，请核对提交' }
function Status({ wx, previous }: { wx: Wechat; previous: { auth?: Wechat; icp?: Wechat } }) {
  const date = (n: number) => new Date(n * 1000).toLocaleDateString('zh-CN')
  return <section className="panel filing-status">
    <div><span className="filing-icon"><AuditOutlined /></span><div>
      <h2>微信认证 <Tag color={wx.verified ? 'success' : undefined}>{wx.verified === undefined ? '未知' : wx.verified ? '已认证' : '未认证'}</Tag></h2>
      <div className="subtle">{wx.subject || '暂未获取主体信息'}{wx.annual && ' · 需年审'}</div>
      {wx.annual_begin && wx.annual_end && <div className="subtle">年审期 {date(wx.annual_begin)} 至 {date(wx.annual_end)}</div>}
      {wx.auth_error && previous.auth && <p className="subtle">上次核实 · {stamp(previous.auth.checked_at)} · {previous.auth.verified ? '已认证' : '未认证'}</p>}
      {wx.auth_error && <Typography.Text type="warning">{wx.auth_error}</Typography.Text>}
    </div></div>
    <div><span className="filing-icon"><FileDoneOutlined /></span><div>
      <h2>小程序备案 <Tag color={wx.icp_status === 6 ? 'success' : undefined}>{wx.is_canceling ? '注销中' : icpStates[wx.icp_status ?? 0] || '未知'}</Tag></h2>
      <div className="subtle">{wx.record_number || wx.icp_error || sms[wx.sms_verify_status ?? 0] || '暂未取得备案号'}</div>
      {wx.icp_error && previous.icp && <p className="subtle">上次核实 · {stamp(previous.icp.checked_at)} · {previous.icp.record_number || icpStates[previous.icp.icp_status!]}</p>}
    </div></div>
  </section>
}

const nextSteps: Record<string, string> = {
  submitting: '请稍后刷新进度，避免重复提交。', authorizing: '请小程序管理员在微信内确认授权。',
  paying: '请小程序管理员在微信内自行支付认证费。', paid: '请等待微信创建审核单。', auth_review: '微信正在审核认证申请。',
  auth_passed: '认证已通过，等待转入备案。', icp_review: '微信正在初审备案申请。', bureau_review: '请留意负责人收到的管局短信。',
  unknown: '请先刷新查询微信结果。仍无法确认时，请联系平台管理员核实。核实前不能重复提交。',
  refill: '请按驳回原因补全资料，在原申请中重新提交。', preparing: '申请尚未提交，结束准备后仍可复用资料库中的材料。',
}
function ProgressInfo({ item, manage, wx }: { item: Progress; manage: boolean; wx: Wechat }) {
  const draft = item.draft
  const missing = draft && missingStep(draft, wx)
  return <div className="filing-wrap">
    <p className="subtle">{item.updated_by} · {stamp(item.updated_at)}{draft && ' · 已保存至第 ' + draft.step + ' 步'}</p>
    {missing && <p>还需补充{['', '主体资料或证照', '联系人、负责人信息或证件', '办理材料'][missing]}。</p>}
    {item.auth_passed && item.kind === 'combined' && <p>微信认证已通过，备案继续在原流程办理。</p>}
    {item.paid && <p>认证费已支付，无需再次支付。</p>}
    {item.verification && <p>{verify[item.verification]}{item.verify_at && ' · 发起于 ' + stamp(item.verify_at)}</p>}
    {item.verification === 'waiting' && <p>微信核验通知有效期为 24 小时。{item.kind === 'combined' ? '二合一任务有效期为 1 天。' : '备案任务有效期为 3 天。'}</p>}
    {item.state === 'bureau_review' && item.sms_verify_status ? <p>{sms[item.sms_verify_status]}</p> : nextSteps[item.state] && <p>{nextSteps[item.state]}</p>}
    {item.reason && <Typography.Text type="danger">{item.reason}</Typography.Text>}
    {item.hints?.map((h, i) => <div key={i}>{h.key_name} · {h.error} {h.suggest}</div>)}
    {manage && <Space>
      {item.verify_url && item.verification === 'waiting' && <a target="_blank" rel="noreferrer" href={item.verify_url}>前往微信核验</a>}
      {!item.paid && item.auth_url && <a target="_blank" rel="noreferrer" href={item.auth_url}>前往微信授权</a>}
      {!item.paid && item.pay_url && item.state === 'paying' && <a target="_blank" rel="noreferrer" href={item.pay_url}>前往微信支付</a>}
    </Space>}
  </div>
}

function Flow({ kind, item }: { kind: Kind; item?: Progress }) {
  const titles = kind === 'combined' ? ['填写资料', '管理员核验', '微信认证', '小程序备案'] :
    kind === 'icp' ? ['填写资料', '管理员核验', '平台初审', '管局审核'] : ['填写资料', '管理员授权与支付', '微信审核']
  let current = 0
  if (item && item.state !== 'draft') {
    if (item.state === 'unknown' || item.state === 'submitting') return null
    if (kind === 'combined' && item.auth_passed || item.state === 'bureau_review') current = 3
    else if (item.state === 'preparing' || (['auth', 'annual'].includes(kind) && ['paying', 'authorizing'].includes(item.state))) current = 1
    else if (item.state !== 'refill') current = 2
  }
  return <Steps size="small" responsive={false} current={current} items={titles.map(title => ({ title }))} />
}

export function MPFiling({ tid, appid, onAuthorize }: { tid: string; appid: string; onAuthorize?: () => void }) {
  const account = authorizerPath(tid, appid)
  const path: ApiPath = `${account}/filing`
  const [result, reload] = useRequest<Overview>(path)
  const [fresh, setFresh] = useState<Overview>()
  const data = fresh ?? (result.status === 'success' ? result.data : undefined)
  const [previous, setPrevious] = useState<{ auth?: Wechat; icp?: Wechat }>({})
  const [editing, setEditing] = useState<Draft>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [dialog, setDialog] = useState<'ways' | 'delete' | 'finish-preparation' | 'detail'>()
  const [id, setId] = useState('')
  const trigger = useRef<HTMLElement | null>(null)
  const [detail, retry] = useRequest<Progress>(dialog === 'detail' ? `${path}/applications/${id}` : null)
  const [page, setPage] = useState(1)
  const item = data?.current
  function show(value: typeof dialog) {
    trigger.current = document.activeElement as HTMLElement
    setDialog(value)
  }
  function close() {
    setDialog(undefined)
    trigger.current?.focus()
  }
  function restart(message = '') {
    setEditing(undefined)
    setPrevious({})
    setFresh(undefined)
    setError(message)
    setPage(1)
    reload()
  }
  async function refresh() {
    if (busy) return
    setBusy(true)
    try {
      const next = await api<Overview>(`${path}/refresh`, { method: 'POST' })
      if (data && data.ownership === next.ownership && data.manage === next.manage) {
        const old = data.wechat
        setPrevious(prev => ({
          auth: old.verified !== undefined ? old : prev.auth,
          icp: old.icp_status !== undefined ? old : prev.icp,
        }))
      } else setPrevious({})
      setFresh(next)
      setError('')
    } catch (cause) {
      if (cause instanceof ApiError && [401, 403, 404, 409].includes(cause.code)) restart(errorText(cause))
      else setError(errorText(cause))
    } finally { setBusy(false) }
  }
  const poll = !editing && !busy && !dialog && item?.verification === 'waiting'
  useEffect(() => {
    if (!poll) return
    const timer = window.setInterval(() => { if (!document.hidden) void refresh() }, 15000)
    return () => window.clearInterval(timer)
  })
  if (!data) return result.status === 'error' ? <RequestError error={result.error} retry={reload} /> : <Loading />
  if (editing) return <MPFilingForm tid={tid} appid={appid} path={path} overview={data} initial={editing} exit={restart} />
  const { actions, manage, view, wechat, blocked } = data
  const history = item ? [item, ...data.history] : data.history
  const recommended = actions.includes('combined') ? 'combined' : actions.includes('annual') ? 'annual' : actions[0]
  const title = (k: Kind) => k === 'auth' && wechat.verified ? '认证改名' : kinds[k]
  const reason = item ? blocked[item.kind] : blocked.combined
  async function start(kind: Kind) {
    if (!data || busy) return
    setBusy(true)
    setError('')
    try {
      const draft = await api<Draft>(`${path}/draft`, { method: 'POST', body: {
        id: '', revision: 0, ownership: data.ownership, kind, step: 1, form: emptyForm(kind, wechat),
      } })
      setDialog(undefined)
      if (draft.kind !== kind || draft.state !== 'draft') restart('已有其他办理事项，请核对最新进度。')
      else setEditing(draft)
    } catch (cause) { setDialog(undefined); setError(errorText(cause)) }
    finally { setBusy(false) }
  }
  async function discard() {
    if (!item || busy) return
    setBusy(true)
    try {
      if (dialog === 'delete') await api(`${path}/draft/${item.id}?revision=${item.revision}`, { method: 'DELETE' })
      else await api(`${path}/actions`, { method: 'POST', body: { id: item.id, revision: item.revision, action: dialog } })
      setDialog(undefined)
      restart()
    } catch (cause) { close(); setError(errorText(cause)) } finally { setBusy(false) }
  }
  const dangerous = dialog === 'delete' || dialog === 'finish-preparation'
  const dialogTitle = dialog === 'delete' ? '删除草稿' : dialog === 'finish-preparation' ? '结束核验准备' : dialog === 'detail' ? '办理详情' : '选择办理方式'
  return <div className="filing">
    <div className="filing-bar"><h2>当前状态</h2><Space>
      <span className="subtle">{stamp(wechat.checked_at)} 更新</span>
      <Button type="link" icon={<ReloadOutlined />} loading={busy} onClick={() => void refresh()}>刷新状态</Button>
      {view && <Link to={`${libraryPath(tid)}?appid=${encodeURIComponent(appid)}`}><FolderOpenOutlined /> 资料库</Link>}
    </Space></div>
    <Status wx={wechat} previous={previous} />
    {(error || data.warning) && <Alert type={error ? 'error' : 'warning'} title={error || data.warning} showIcon />}
    <section className="panel filing-focus">
      <div className="filing-bar"><div>
        <h2>{item ? kinds[item.kind] : recommended && manage ? title(recommended) : '当前没有在办申请'}
          {item ? <Tag>{states[item.state]}</Tag> : recommended && manage ? <Tag color="success">推荐</Tag> : null}</h2>
        {item ? <ProgressInfo item={item} manage={manage} wx={wechat} /> : manage && recommended && <p className="subtle">
          {recommended === 'combined' ? '一次填写，认证通过后继续办理备案。' : '可复用当前工作空间已保存的资料。'}</p>}
      </div>
      {!manage ? <Tag>仅可查看进度</Tag> : item ? item.draft && <Button disabled={busy} type="primary" onClick={() => setEditing(item.draft)}>
        {item.state === 'refill' ? '修改并重提' : item.verification === 'verified' ? '核对提交' : '继续填写'}</Button> :
        <Space><Button type="link" disabled={busy} onClick={() => show('ways')}>{recommended ? '其他办理方式' : '查看办理条件'}</Button>
          {recommended && <Button loading={busy} type="primary" onClick={() => void start(recommended)}>开始办理<ArrowRightOutlined /></Button>}</Space>}
      </div>
      {manage && reason && (!recommended || item) && <div className="filing-bar"><span>{reason}</span><Space>
        <Link to={account + '/basic-info'}>基本信息</Link><Link to={account + '/categories'}>服务类目</Link>
        <Link to={account + '/permissions'}>权限集</Link>{onAuthorize && <Button type="link" onClick={onAuthorize}>重新授权</Button>}
      </Space></div>}
      {(item || recommended) && <Flow kind={item?.kind ?? recommended} item={item} />}
    </section>
    <section className="table-panel">
      <div className="table-tools"><h2>办理记录 <span className="subtle">共 {history.length} 条</span></h2></div>
      <Table<Progress> size="small" rowKey="id" dataSource={history} locale={{ emptyText: '暂无办理记录' }}
        pagination={{ current: page, pageSize: 10, onChange: setPage, hideOnSinglePage: true, showSizeChanger: false }}
        columns={[
          { title: '序号', width: 60, render: (_, __, i) => (page - 1) * 10 + i + 1 },
          { title: '办理事项', render: (_, r) => kinds[r.kind] },
          { title: '当前状态', render: (_, r) => states[r.state] },
          { title: '最近操作人', dataIndex: 'updated_by' },
          { title: '更新时间', render: (_, r) => stamp(r.updated_at) },
          { title: '操作', render: (_, r) => <Space>
            <Button type="link" disabled={busy} onClick={() => { setId(r.id); show('detail') }}>查看详情</Button>
            {manage && r === item && r.actions?.includes('delete') && <Button type="link" disabled={busy} danger onClick={() => show('delete')}>删除草稿</Button>}
            {manage && r === item && r.actions?.includes('finish-preparation') && <Button type="link" disabled={busy} danger onClick={() => show('finish-preparation')}>结束准备</Button>}
          </Space> },
        ]} />
    </section>
    <Modal open={!!dialog} centered title={dialogTitle} onCancel={close} closable={!busy} mask={{ closable: !busy }} keyboard={!busy}
      footer={<Space><Button onClick={close} disabled={busy}>{dangerous ? '取消' : '关闭'}</Button>
        {dangerous && <Button danger type="primary" loading={busy} onClick={() => void discard()}>{dialogTitle}</Button>}</Space>}>
      {dangerous && item && <p>{dialogTitle}后，「{wechat.nickname || appid}」的{kinds[item.kind]}申请将无法继续。资料库中的资料和原件仍会保留。</p>}
      {dialog === 'detail' && (detail.status === 'error' ? <RequestError error={detail.error} retry={retry} /> : detail.status === 'loading' ? <Loading /> :
        <><h3>{kinds[detail.data.kind]} · {states[detail.data.state]}</h3><ProgressInfo item={detail.data} manage={manage} wx={wechat} /></>)}
      {dialog === 'ways' && (Object.keys(kinds) as Kind[]).map(kind => <div className="filing-bar" key={kind}>
        <div><strong>{title(kind)}</strong><p className="subtle">{blocked[kind]}</p></div>
        {actions.includes(kind) && <Button loading={busy} onClick={() => void start(kind)}>办理</Button>}
      </div>)}
    </Modal>
  </div>
}
