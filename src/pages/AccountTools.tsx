import { useEffect, useState, type ReactNode } from 'react'
import { Alert, Button, Empty, Form, Input, Modal, Select, Space, Table, Tag } from 'antd'
import { Link } from 'react-router-dom'
import { api, ApiError, errorText, imageApi, type ApiPath } from '../lib/api'
import { authorizerPath, workspacePath, type WorkspaceDetail } from '../lib/model'
import { useRequest } from '../lib/useRequest'
import { PanelHeading } from '../ui'
import { Dispatch } from './Dispatch'
import { ActionModal, ReadState } from './MPForms'
import { MPSettings } from './MPSettings'

interface Version {
  id: string; user_version: string; user_desc: string; stage: string; audit_id: string
  audit_reason: string; created_at: string; audited_at: string | null
}
type Slots = Record<'trial' | 'auditing' | 'approved' | 'released', Version | null>
type Section = 'versions' | 'audits' | 'domain' | 'privacy' | 'dispatch'
type Props = { workspace: WorkspaceDetail; appid: string; section: Section }
type Operation = 'commit' | 'audit' | 'withdraw' | 'release' | 'revert' | 'sync'
const actions = { commit: '提交代码', audit: '提交审核', withdraw: '撤回审核', release: '发布版本', revert: '回退版本', sync: '同步审核' }
const stages: Record<string, string> = { committed: '体验版', auditing: '审核中', audit_ok: '审核通过', audit_fail: '审核驳回', released: '已发布', superseded: '历史版本' }
const stageColors: Record<string, string> = { auditing: 'warning', audit_ok: 'success', audit_fail: 'error', released: 'success' }

export function AccountTools({ workspace, appid, section }: Props) {
  const path = authorizerPath(workspace.tenant_id, appid)
  if (section === 'dispatch') return workspace.permissions.includes('dispatch.manage')
    ? <Dispatch key={path} path={path} /> : <Alert title="没有事件转发管理权限" type="info" showIcon />
  if (section === 'domain' || section === 'privacy') return <MPSettings key={`${path}/${section}`} path={path} permissions={workspace.permissions} section={section} />
  return <Versions key={`${path}/${section}`} path={path} workspace={workspace} appid={appid} section={section} />
}

function QRCode({ path, close }: { path: ApiPath; close: () => void }) {
  const [url, setURL] = useState('')
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    let url: string | undefined
    void imageApi(`${path}/qrcode`, controller.signal).then(blob => {
      if (controller.signal.aborted) return
      url = URL.createObjectURL(blob)
      setURL(url)
    }).catch(e => { if (!controller.signal.aborted) setError(errorText(e)) })
    return () => { controller.abort(); if (url) URL.revokeObjectURL(url) }
  }, [path, attempt])
  return <Modal centered open title="体验二维码" onCancel={close} footer={<Button onClick={close}>关闭</Button>}>
    {url ? <img alt="用微信扫码打开体验版" width={240} height={240} src={url} /> :
      error ? <Alert type="error" title={error} action={<Button onClick={() => { setError(''); setAttempt(attempt + 1) }}>重试</Button>} /> : <p>正在读取二维码…</p>}
  </Modal>
}

interface Template { template_id: string; user_version: string; user_desc: string }
function parseJSON(text: string, array: boolean) {
  let data: unknown
  try { data = JSON.parse(text) } catch { throw Error('JSON 格式有误，请检查括号、引号和逗号。') }
  if (array) {
    if (!Array.isArray(data) || data.some(v => !v || typeof v !== 'object' || Array.isArray(v))) throw Error('页面类目应填写 JSON 对象数组。')
  } else if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error('扩展配置应填写 JSON 对象。')
  return data as object
}

function VersionAction({ action, slots, path, appid, tenantID, close, reload, done }: {
  action: Operation; slots: Slots; path: ApiPath; appid: string; tenantID: string
  close: () => void; reload: () => void; done: (message: string) => void
}) {
  const [templates, retryTemplates] = useRequest<{ items: Template[] }>(action === 'commit' ? `${workspacePath(tenantID)}/templates` : null)
  const [history, retryHistory] = useRequest<{ items: { user_version: string; user_desc: string }[] }>(action === 'revert' ? `${path}/history-versions` : null)
  const [template, setTemplate] = useState('')
  const [version, setVersion] = useState('')
  const [desc, setDesc] = useState(action === 'audit' ? slots.trial?.user_desc ?? '' : '')
  const [extra, setExtra] = useState('')
  const [feedback, setFeedback] = useState('')
  const [target, setTarget] = useState('')
  const [stale, setStale] = useState(false)
  async function submit() {
    let body: object | undefined
    if (action === 'commit') {
      if (!template || !version.trim()) throw Error('请选择模板并填写版本号。')
      body = { template_id: template, user_version: version.trim(), user_desc: desc, ext_json: JSON.stringify({ ...(extra.trim() ? parseJSON(extra, false) : {}), extAppid: appid }) }
    } else if (action === 'audit') body = { version_desc: desc, feedback_info: feedback, item_list: extra.trim() ? parseJSON(extra, true) : undefined }
    else if (action === 'revert') body = { app_version: target }
    try {
      const result = await api<{ audit_applied?: boolean } | null>(`${path}/${action === 'withdraw' ? 'audit' : action}`, {
        method: action === 'withdraw' ? 'DELETE' : 'POST', body,
      })
      done(action === 'sync' ? result?.audit_applied ? '已按微信审核结果更新记录。' : '已同步，审核记录无需更新。' : `${actions[action]}成功。`)
      reload()
    } catch (e) {
      if (e instanceof ApiError && e.subCode && e.subCode >= 40910 && e.subCode <= 40914) {
        setStale(true)
        reload()
        throw Error(e.subCode === 40910 ? '微信授权已失效，请关闭窗口并重新授权。' : e.message + '。版本状态已刷新，请关闭窗口核对后再操作。')
      }
      throw e
    }
  }
  return <ActionModal title={actions[action]} close={close} run={submit} danger={['release', 'withdraw', 'revert'].includes(action)}
    disabled={stale || action === 'commit' && (!template || !version.trim()) || action === 'revert' && history.status !== 'success'}>
    {action === 'commit' && <Form layout="vertical">
      {templates.status !== 'success' ? <ReadState error={templates.status === 'error' && templates.error} retry={retryTemplates} /> :
        <Form.Item label="代码模板" htmlFor="template"><Select id="template" value={template || undefined} placeholder="选择工作空间可用的模板"
          notFoundContent="暂无可用模板，请联系平台管理员" options={templates.data.items.map(t => ({ value: t.template_id, label: `#${t.template_id} · ${t.user_version} ${t.user_desc}` }))}
          onChange={value => { setTemplate(value); const t = templates.data.items.find(t => t.template_id === value); setVersion(t?.user_version ?? ''); setDesc(t?.user_desc ?? '') }} /></Form.Item>}
      <Form.Item label="版本号" htmlFor="version"><Input id="version" value={version} onChange={e => setVersion(e.target.value)} /></Form.Item>
      <Form.Item label="版本说明" htmlFor="desc"><Input.TextArea id="desc" value={desc} onChange={e => setDesc(e.target.value)} /></Form.Item>
      <Form.Item label="扩展配置（选填，JSON 对象）" htmlFor="extra"><Input.TextArea id="extra" value={extra} onChange={e => setExtra(e.target.value)} /></Form.Item>
      {slots.trial && <Alert type="warning" title={`提交后将替换当前体验版 ${slots.trial.user_version}。`} />}
    </Form>}
    {action === 'audit' && <Form layout="vertical"><p>提交体验版 {slots.trial?.user_version} 给微信审核。</p>
      <Form.Item label="版本说明" htmlFor="audit-desc"><Input.TextArea id="audit-desc" value={desc} onChange={e => setDesc(e.target.value)} /></Form.Item>
      <Form.Item label="反馈说明" htmlFor="feedback"><Input.TextArea id="feedback" value={feedback} onChange={e => setFeedback(e.target.value)} /></Form.Item>
      <Form.Item label="页面类目（选填，JSON 数组）" htmlFor="audit-items"><Input.TextArea id="audit-items" value={extra} onChange={e => setExtra(e.target.value)} /></Form.Item>
    </Form>}
    {action === 'withdraw' && <p>确认撤回 {slots.auditing?.user_version} 的审核申请？如需发布，请重新提交审核。</p>}
    {action === 'release' && <p>确认发布审核通过的 {slots.approved?.user_version}？微信用户将可使用这个版本。</p>}
    {action === 'sync' && <p>从微信读取最近一次审核结果并更新本地记录。</p>}
    {action === 'revert' && <><p>当前线上版本为 {slots.released?.user_version}。确认后线上用户将使用选定的历史版本。</p>
      {history.status === 'success' ? <Form layout="vertical"><Form.Item label="回退目标" htmlFor="revert-target"><Select id="revert-target" value={target} onChange={setTarget}
        options={[{ value: '', label: '上一版' }, ...history.data.items.map(item => ({ value: item.user_version, label: `${item.user_version} · ${item.user_desc}` }))]} /></Form.Item></Form> :
        <ReadState error={history.status === 'error' && history.error} retry={retryHistory} />}</>}
  </ActionModal>
}

function VersionSlot({ title, version, empty, children }: { title: string; version: Version | null; empty: string; children?: ReactNode }) {
  return <div className="account-version-slot">
    <h3>{title}</h3>
    <strong className={version ? 'account-slot-version account-detail-mono' : 'account-slot-version subtle'}>
      {version ? version.user_version || '—' : '暂无版本'}
    </strong>
    <p className="subtle account-slot-description" title={version?.user_desc || undefined}>{version ? version.user_desc : empty}</p>
    <div className="account-slot-actions">{children}</div>
  </div>
}

function VersionStatus({ version, audit }: { version: Version; audit: boolean }) {
  const stage = audit && (version.stage === 'released' || version.stage === 'superseded') ? 'audit_ok' : version.stage
  const label = stage === 'committed' && version.audit_id !== '0' ? '已撤回审核' : stages[stage] ?? stage
  return <Tag color={stageColors[stage]}>{label}</Tag>
}

function AuditFeedback({ version }: { version: Version }) {
  if (!version.audit_reason) return '—'
  return <details className="account-audit-feedback">
    <summary><span className="account-audit-preview">{version.audit_reason}</span><span className="account-audit-collapse">收起反馈</span></summary>
    <p>{version.audit_reason}</p>
  </details>
}

function auditFeedbackTime(version: Version) {
  // 重新提审会复用版本记录，审核中的 audited_at 可能来自上一次审核。
  return version.audited_at && version.stage !== 'auditing' && version.stage !== 'committed'
    ? new Date(version.audited_at).toLocaleString('zh-CN') : '—'
}

function Versions({ path, workspace, appid, section }: Omit<Props, 'section'> & { path: ApiPath; section: 'versions' | 'audits' }) {
  const [page, setPage] = useState(1)
  const [slots, reloadSlots] = useRequest<Slots>(section === 'versions' ? `${path}/slots` : null)
  const [rows, reloadRows] = useRequest<{ items: Version[]; total: number }>(`${path}/${section}?limit=20&offset=${(page - 1) * 20}`)
  const [action, setAction] = useState<{ kind: Operation; slots: Slots }>()
  const [qr, setQR] = useState(false)
  const [notice, setNotice] = useState('')
  const can = (permission: string) => workspace.permissions.includes(permission)
  function reload() { reloadSlots(); reloadRows() }
  const data = slots.status === 'success' ? slots.data : undefined
  function open(kind: Operation) { if (data) setAction({ kind, slots: data }) }
  const audits = section === 'audits'
  return <>
    {!audits && <section className="panel account-table-panel">
      <PanelHeading title="当前版本" action={<Space>
        {can('mp.audit') && <Button disabled={!data} onClick={() => open('sync')}>同步审核</Button>}
        {can('mp.code.commit') && <Button type="primary" disabled={!data} onClick={() => open('commit')}>提交代码</Button>}
      </Space>} />
      {data ? <div className="account-version-slots account-table-body">
        <VersionSlot title="体验版" version={data.trial} empty="从代码模板提交体验版。">
          <Button size="small" type="link" className="plain-action" disabled={!data.trial} onClick={() => setQR(true)}>体验二维码</Button>
          {can('mp.audit') && <Button size="small" disabled={!data.trial || !!data.auditing} onClick={() => open('audit')}>提交审核</Button>}
        </VersionSlot>
        <VersionSlot title="审核中" version={data.auditing} empty="当前没有进行中的审核。">
          {can('mp.audit') && <Button size="small" disabled={!data.auditing} onClick={() => open('withdraw')}>撤回审核</Button>}
        </VersionSlot>
        <VersionSlot title="待发布" version={data.approved} empty="审核通过后可发布。">
          {can('mp.release') && <Button size="small" type="primary" disabled={!data.approved} onClick={() => open('release')}>发布版本</Button>}
        </VersionSlot>
        <VersionSlot title="线上版" version={data.released} empty="尚未发布版本。">
          {can('mp.release') && <Button size="small" disabled={!data.released} onClick={() => open('revert')}>回退版本</Button>}
        </VersionSlot>
      </div> : <ReadState error={slots.status === 'error' && slots.error} retry={reloadSlots} />}
      <p className="account-action-feedback" role="status">{notice}</p>
    </section>}
    <section className="panel account-table-panel">
      <PanelHeading title={audits ? '审核记录' : '版本记录'} action={audits &&
        <Link className="account-detail-back account-table-link" to={`${path}/versions`}>版本与发布</Link>} />
      {audits && <p className="subtle account-table-description">查看已提交微信审核的版本和反馈。</p>}
      {rows.status !== 'success' ? <ReadState error={rows.status === 'error' && rows.error} retry={reloadRows} /> :
        <div className="account-table-body"><Table<Version> size="small" tableLayout="fixed" dataSource={rows.data.items} rowKey="id"
          locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={audits ? '尚无审核记录，提交体验版审核后会在这里显示。' : '尚无版本记录，提交代码后会在这里显示。'} /> }}
          pagination={{ current: page, pageSize: 20, showSizeChanger: false, total: rows.data.total, onChange: setPage, hideOnSinglePage: true }}
          columns={[
            { title: '版本', width: '13%', dataIndex: 'user_version', className: 'account-detail-mono' },
            { title: audits ? '审核结果' : '状态', width: '16%', render: (_, v) => <VersionStatus version={v} audit={audits} /> },
            ...(audits ? [
              { title: '审核单号', width: '17%', className: 'account-detail-mono', render: (_: unknown, v: Version) => v.audit_id === '0' ? '—' : v.audit_id },
              { title: '微信反馈时间', width: '21%', className: 'account-detail-mono', render: (_: unknown, v: Version) => auditFeedbackTime(v) },
              { title: '微信反馈', render: (_: unknown, v: Version) => <AuditFeedback version={v} /> },
            ] : [
              { title: '版本说明', dataIndex: 'user_desc' },
              { title: '创建时间', width: '24%', className: 'account-detail-mono', render: (_: unknown, v: Version) => new Date(v.created_at).toLocaleString() },
            ]),
          ]} /></div>}
    </section>
    {action && <VersionAction action={action.kind} slots={action.slots} path={path} appid={appid} tenantID={workspace.tenant_id}
      close={() => setAction(undefined)} done={setNotice} reload={reload} />}
    {qr && <QRCode path={path} close={() => setQR(false)} />}
  </>
}
