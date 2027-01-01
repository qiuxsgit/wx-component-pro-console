import { useEffect, useState, type ReactNode } from 'react'
import { Alert, Button, Checkbox, Empty, Form, Input, Modal, Select, Space, Switch, Table, Tabs, Tag } from 'antd'
import DOMPurify from 'dompurify'
import { Link } from 'react-router-dom'
import { focusFormError } from '../lib/accountForms'
import { api, ApiError, errorText, imageApi, type ApiPath } from '../lib/api'
import { authorizerPath, workspacePath, type WorkspaceDetail } from '../lib/model'
import { useRequest } from '../lib/useRequest'
import { PanelHeading } from '../ui'
import { AuditScreenshots } from './AuditScreenshots'
import { Dispatch } from './Dispatch'
import { AuditCategories } from './MPCategories'
import { ActionModal, ReadState } from './MPForms'

interface Version {
  id: string; user_version: string; user_desc: string; stage: string; audit_id: string
  audit_reason: string; audit_screenshot_count: number; created_at: string; audited_at: string | null; updated_at: string
  committed_at: string | null; released_at: string | null
  auto_release: boolean; auto_release_status: 'none' | 'running' | 'success' | 'failed'; auto_release_error: string
}
type Slots = Record<'trial' | 'auditing' | 'approved' | 'released', Version | null>
type Section = 'versions' | 'audits' | 'dispatch'
type Props = { workspace: WorkspaceDetail; appid: string; section: Section; autoRelease: ReturnType<typeof useAutoRelease> }
type Notice = { text: string; error?: boolean }
type Operation = 'commit' | 'audit' | 'withdraw' | 'release' | 'revert' | 'sync'
const actions = { commit: '提交代码', audit: '提交审核', withdraw: '撤回审核', release: '发布版本', revert: '回退版本', sync: '同步审核' }
const stages: Record<string, string> = { committed: '体验版', auditing: '审核中', audit_ok: '审核通过', audit_expired: '已被替代', audit_fail: '审核驳回', released: '已发布', superseded: '历史版本' }
const stageColors: Record<string, string> = { auditing: 'warning', audit_ok: 'success', audit_fail: 'error', released: 'success' }
const PAGE_SIZE = 20
const PUBLISH_TIMEOUT_MS = 60_000

export function useAutoRelease(path: ApiPath) {
  const [change, setChange] = useState<{ saving: boolean; revision: number; notice?: Notice }>({ saving: false, revision: 0 })
  async function save(version: Version, enabled: boolean) {
    setChange(previous => ({ saving: true, revision: previous.revision }))
    let notice: Notice
    try {
      await api(`${path}/versions/${version.id}/auto-release`, {
        method: 'PUT', body: { audit_id: version.audit_id, auto_release: enabled },
      })
      notice = { text: '自动发布设置已保存。' }
    } catch (e) {
      notice = { error: true, text: `自动发布设置保存失败。${errorText(e)}` }
    }
    setChange(previous => ({ saving: false, revision: previous.revision + 1, notice }))
  }
  return { ...change, save }
}

export function AccountTools({ workspace, appid, section, autoRelease }: Props) {
  const path = authorizerPath(workspace.tenant_id, appid)
  if (section === 'dispatch') return workspace.permissions.includes('dispatch.manage')
    ? <Dispatch key={path} path={path} /> : <Alert title="没有事件转发管理权限" type="info" showIcon />
  const scope = [path, section, workspace.status, workspace.role, ...workspace.permissions.slice().sort()].join('/')
  return <Versions key={scope} path={path} workspace={workspace} appid={appid} section={section} autoRelease={autoRelease} />
}

function QRCode({ path, close }: { path: ApiPath; close: () => void }) {
  const [url, setURL] = useState('')
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    let url: string | undefined
    void imageApi(`${path}/qrcode`, { signal: controller.signal, cache: 'no-store' }).then(blob => {
      if (controller.signal.aborted) return
      url = URL.createObjectURL(blob)
      setURL(url)
    }).catch(e => { if (!controller.signal.aborted) setError(errorText(e)) })
    return () => { controller.abort(); if (url) URL.revokeObjectURL(url) }
  }, [path, attempt])
  function refresh() {
    setURL('')
    setError('')
    setAttempt(previous => previous + 1)
  }
  return <Modal centered open title="体验二维码" onCancel={close} footer={<Space>
    <Button disabled={!url && !error} onClick={refresh}>{error ? '重试' : '刷新'}</Button>
    <Button onClick={close}>关闭</Button>
  </Space>}>
    <div style={{ minHeight: 240 }}>
      {url ? <img alt="用微信扫码打开体验版" width={240} height={240} src={url} style={{ display: 'block', marginInline: 'auto' }} /> :
        error ? <Alert type="error" showIcon title={error} /> : <p role="status">正在读取二维码…</p>}
    </div>
  </Modal>
}

interface Template { template_id: string; user_version: string; user_desc: string; template_type: number; create_time: number }
interface DraftProject { project_id: string; name: string; visibility: 1 | 2; shared: boolean }
interface Draft {
  draft_id: string; create_time: number; source_miniprogram_appid: string; source_miniprogram: string
  user_version: string; user_desc: string; projects: DraftProject[]
}
interface ImportResult {
  status: 'committed' | 'pending' | 'commit_failed' | 'unknown' | 'unrecorded'
  template_id?: string; message?: string
}
interface CommitFields { draft: string; project: string; template: string; version: string; desc?: string; extra?: string }
function codeOption({ data }: { data: { label: string; description: string; created: number } }) {
  return <div style={{ whiteSpace: 'normal', overflowWrap: 'anywhere' }}>
    <strong>{data.label}</strong>
    {data.description && <div>{data.description}</div>}
    {data.created > 0 && <div className="subtle">{new Date(data.created * 1000).toLocaleString('zh-CN', { hour12: false })}</div>}
  </div>
}

function parseJSON(text: string, array: boolean) {
  let data: unknown
  try { data = JSON.parse(text) } catch { throw Error('JSON 格式有误，请检查括号、引号和逗号。') }
  if (array) {
    if (Array.isArray(data) && data.length > 5) throw Error('最多选择 5 个提审类目。')
    if (!Array.isArray(data) || data.some(v => !v || typeof v !== 'object' || Array.isArray(v))) throw Error('页面类目应填写 JSON 对象数组。')
  } else if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error('扩展配置应填写 JSON 对象。')
  return data as object
}

function VersionAction({ action, slots, path, appid, tenantID, canRelease, close, reload, done }: {
  action: Operation; slots: Slots; path: ApiPath; appid: string; tenantID: string
  canRelease: boolean
  close: () => void; reload: () => void; done: (message: string) => void
}) {
  const isCommit = action === 'commit'
  const [commitForm] = Form.useForm<CommitFields>()
  const [templates, retryTemplates] = useRequest<{ items: Template[]; developer_mode?: boolean }>(isCommit ? `${workspacePath(tenantID)}/templates` : null)
  const developer = templates.status === 'success' && templates.data.developer_mode === true
  const [useTemplate, setUseTemplate] = useState(false)
  const fromDraft = developer && !useTemplate
  const [drafts, retryDrafts] = useRequest<{ items: Draft[] }>(developer ? `${path}/template-drafts` : null)
  const draftID = Form.useWatch('draft', commitForm)
  const projectID = Form.useWatch('project', commitForm)
  const availableDrafts = drafts.status === 'success' ? drafts.data.items
    .filter(d => d.source_miniprogram_appid && d.projects.length)
    .sort((a, b) => b.create_time - a.create_time) : []
  const draft = availableDrafts.find(d => d.draft_id === draftID)
  const project = draft?.projects.find(p => p.project_id === projectID)
  const [retryID, setRetryID] = useState('')
  const [sending, setSending] = useState(false)
  const [history, retryHistory] = useRequest<{ items: { user_version: string; user_desc: string }[] }>(action === 'revert' ? `${path}/history-versions` : null)
  const [desc, setDesc] = useState(action === 'audit' ? slots.trial?.user_desc ?? '' : '')
  const [extra, setExtra] = useState('')
  const [feedback, setFeedback] = useState('')
  const [target, setTarget] = useState('')
  const [autoRelease, setAutoRelease] = useState(false)
  const [stale, setStale] = useState(false)
  const availableTemplates = templates.status === 'success'
    ? [...templates.data.items].sort((a, b) => b.create_time - a.create_time) : []
  function draftFields() {
    if (drafts.status !== 'success') return <ReadState error={drafts.status === 'error' && drafts.error} retry={retryDrafts} />
    if (!availableDrafts.length) return <Alert type="info" showIcon title="暂无可用草稿，请上传代码或联系平台管理员检查开发 AppID。" />
    return <>
      <Form.Item name="draft" label="选择草稿">
        <Select placeholder="选择开发者工具上传的草稿" disabled={sending || stale || !!retryID}
          options={availableDrafts.map(d => ({
            value: d.draft_id,
            label: `${d.user_version || '（无版本号）'} · ${d.source_miniprogram} · ${d.source_miniprogram_appid}`,
            description: d.user_desc,
            created: d.create_time,
          }))} optionRender={codeOption} onChange={value => {
            const selected = availableDrafts.find(d => d.draft_id === value)!
            commitForm.setFieldsValue({
              version: selected.user_version, desc: selected.user_desc,
              project: selected.projects.length === 1 ? selected.projects[0].project_id : undefined,
            })
          }} />
      </Form.Item>
      <Form.Item name="project" label="模板项目" extra={project && (project.visibility === 1 || project.shared) &&
        <Alert showIcon type="warning" title="入库并确认归属后，其他获授权的工作空间也能使用该模板，即使体验版提交失败。" />}>
        <Select placeholder="请选择草稿所属项目" disabled={!draft || sending || stale || !!retryID}
          options={draft?.projects.map(p => ({
            value: p.project_id,
            label: `${p.name} · ${p.visibility === 1 ? '通用' : p.shared ? '专用，与其他工作空间共享' : '专用，仅本工作空间可见'}`,
          }))} />
      </Form.Item>
    </>
  }

  async function submit(): Promise<void | false> {
    let body: object | undefined
    if (isCommit) {
      const fields = await commitForm.validateFields().catch(() => undefined)
      if (!fields) {
        const invalid = (['template', 'version', 'extra'] as const).find(field => commitForm.getFieldError(field).length)
        if (invalid) focusFormError(commitForm, [invalid])
        return false
      }
      const config = fields.extra?.trim()
      body = {
        ...(!fromDraft || retryID ? { template_id: retryID || fields.template } : {
          draft_id: fields.draft, draft_created_at: draft?.create_time, project_id: fields.project,
        }),
        user_version: fields.version.trim(),
        user_desc: fields.desc ?? '',
        ext_json: JSON.stringify({ ...(config ? parseJSON(config, false) : {}), extAppid: appid }),
      }
    } else if (action === 'audit' && slots.trial) {
      body = {
        version_id: slots.trial.id,
        version_desc: desc,
        feedback_info: feedback,
        item_list: extra.trim() ? parseJSON(extra, true) : undefined,
        auto_release: canRelease && autoRelease,
      }
    } else if (action === 'release' && slots.approved) {
      body = { version_id: slots.approved.id, audit_id: slots.approved.audit_id }
    } else if (action === 'revert') body = { app_version: target }
    try {
      if (developer) setSending(true)
      if (fromDraft && !retryID) {
        const result = await api<ImportResult>(`${path}/import-and-commit`, { method: 'POST', body })
        if (result.status === 'committed') {
          done('已入库并提交体验版。')
          reload()
          return
        }
        if (result.status === 'commit_failed' && result.template_id) {
          setRetryID(result.template_id)
          throw Error(`模板 #${result.template_id} 已入库，提交体验版失败。${result.message ?? ''}`)
        }
        setStale(true)
        const message = result.status === 'pending' ? '入库待确认，请联系平台管理员核实，确认后可从代码模板提交。'
          : result.status === 'unrecorded' ? '体验版已上传但未记账，请联系平台管理员核实，不要重复提交。'
            : '提交结果未知，请先核实体验版，不要重复提交。'
        throw Error(result.message?.trim() || message)
      }
      const result = await api<{ audit_applied?: boolean } | null>(`${path}/${action === 'withdraw' ? 'audit' : action}`, {
        method: action === 'withdraw' ? 'DELETE' : 'POST', body,
      })
      done(action === 'sync' ? result?.audit_applied ? '已按微信审核结果更新记录。' : '同步完成，请查看当前版本状态。' : `${actions[action]}成功。`)
      reload()
    } catch (e) {
      if (fromDraft && (e instanceof TypeError || e instanceof SyntaxError || e instanceof ApiError && e.code >= 500)) {
        setStale(true)
        throw Error((e instanceof ApiError ? e.message + '。' : '请求中断。') + '请联系管理员核实模板和体验版状态，不要重复提交。')
      }
      if (e instanceof ApiError && e.subCode && e.subCode >= 40910 && e.subCode <= 40914) {
        setStale(true)
        reload()
        throw Error(e.subCode === 40910 ? '微信授权已失效，请关闭窗口并重新授权。' : e.message + '。版本状态已刷新，请关闭窗口核对后再操作。')
      }
      if (e instanceof ApiError && (e.code === 409 || e.subCode === 40900)) {
        setStale(true)
        reload()
      }
      throw e
    } finally {
      if (developer) setSending(false)
    }
  }
  return <ActionModal key={useTemplate ? 'template' : 'default'} title={isCommit ? <>
    <div>提交代码</div>
    <div className="subtle" style={{ marginTop: 4, fontWeight: 400 }}>目标小程序 <span className="account-detail-mono">{appid}</span></div>
  </> : actions[action]} close={close} run={submit} danger={['release', 'withdraw', 'revert'].includes(action)}
    okText={retryID ? '重试提交体验版' : fromDraft ? '入库并提交体验版' : isCommit ? '上传为体验版' : undefined}
    modalProps={isCommit ? { width: 680, styles: {
      container: { display: 'flex', flexDirection: 'column', maxHeight: 'min(760px, calc(100dvh - 32px))' },
      header: { flexShrink: 0, paddingBottom: 14, borderBottom: '1px solid var(--ant-color-border-secondary)' },
      body: { minHeight: 0, overflowY: 'auto', padding: '4px 2px 0' },
      footer: { flexShrink: 0, paddingTop: 12, borderTop: '1px solid var(--ant-color-border-secondary)' },
    } } : undefined}
    footerNotice={isCommit ? (slots.trial ? <Alert type="warning" showIcon
      title={<>上传将覆盖当前体验版 <strong className="account-detail-mono">{slots.trial.user_version || '（无版本号）'}</strong>。</>} /> : null) : undefined}
    disabled={stale || isCommit && (fromDraft ? !project : availableTemplates.length === 0) || action === 'revert' && history.status !== 'success'}>
    {isCommit && <Form form={commitForm} layout="vertical" requiredMark={false} disabled={sending || stale}>
      {developer && <Tabs activeKey={fromDraft ? 'draft' : 'template'} onChange={key => {
        setUseTemplate(key === 'template')
        commitForm.resetFields(['draft', 'project', 'template', 'version', 'desc'])
      }} items={[
        { key: 'draft', label: '开发草稿', disabled: sending || stale },
        { key: 'template', label: '代码模板', disabled: sending || stale || !!retryID },
      ]} />}
      {templates.status !== 'success' ? <ReadState error={templates.status === 'error' && templates.error} retry={retryTemplates} /> :
        fromDraft ? draftFields() :
        availableTemplates.length === 0 ? <Alert type="info" showIcon title="暂无可用模板，请联系平台管理员" /> :
          <Form.Item name="template" label="代码模板" rules={[{ required: true, message: '请选择代码模板' }]}
            extra="选择后自动填入版本号和版本说明，可继续编辑。">
            <Select placeholder="选择工作空间可用的模板" options={availableTemplates.map(t => ({
              value: t.template_id,
              label: `${t.user_version || '（无版本号）'} · #${t.template_id} · ${t.template_type === 1 ? '标准模板' : '普通模板'}`,
              description: t.user_desc,
              created: t.create_time,
            }))} optionRender={codeOption} onChange={value => {
              const selected = availableTemplates.find(t => t.template_id === value)
              if (selected) commitForm.setFieldsValue({ version: selected.user_version, desc: selected.user_desc })
            }} />
          </Form.Item>}
      <Form.Item name="version" label="版本号" rules={[{ required: true, whitespace: true, message: '请输入版本号' }]}>
        <Input className="account-detail-mono" style={{ maxWidth: 216 }} placeholder="例如 1.4.6" />
      </Form.Item>
      <Form.Item name="desc" label="版本说明">
        <Input.TextArea rows={3} placeholder="填写本次更新内容" />
      </Form.Item>
      <Form.Item name="extra" label={<>扩展配置 <span className="subtle" style={{ marginInlineStart: 6 }}>可选</span></>}
        extra={<>填写 JSON 对象即可。提交时会自动填入目标小程序的 <code>extAppid</code>。</>}
        rules={[{ validator: async (_, value?: string) => { if (value?.trim()) parseJSON(value, false) } }]}>
        <Input.TextArea rows={3} className="account-detail-mono" placeholder={'{"ext":{}}'} spellCheck={false} />
      </Form.Item>
    </Form>}
    {action === 'audit' && <Form layout="vertical"><p>提交体验版 {slots.trial?.user_version} 给微信审核。</p>
      <Form.Item label="版本说明" htmlFor="audit-desc"><Input.TextArea id="audit-desc" value={desc} onChange={e => setDesc(e.target.value)} /></Form.Item>
      <Form.Item label="反馈说明" htmlFor="feedback"><Input.TextArea id="feedback" value={feedback} onChange={e => setFeedback(e.target.value)} /></Form.Item>
      <AuditCategories path={path} value={extra} onChange={setExtra} />
      {canRelease && <Checkbox checked={autoRelease} onChange={e => setAutoRelease(e.target.checked)}>审核通过后自动发布</Checkbox>}
    </Form>}
    {action === 'withdraw' && <p>确认撤回 {slots.auditing?.user_version} 的审核申请？如需发布，请重新提交审核。</p>}
    {action === 'release' && <p>确认发布审核通过的 {slots.approved?.user_version}？微信用户将可使用这个版本。</p>}
    {action === 'sync' && <>
      <p>从微信读取最近一次审核结果并更新本地记录。</p>
      {slots.auditing?.auto_release && <p>如果微信确认本次审核通过，将自动发布该版本。</p>}
    </>}
    {action === 'revert' && <><p>当前线上版本为 {slots.released?.user_version}。确认后线上用户将使用选定的历史版本。</p>
      {history.status === 'success' ? <Form layout="vertical"><Form.Item label="回退目标" htmlFor="revert-target"><Select id="revert-target" value={target} onChange={setTarget}
        options={[{ value: '', label: '上一版' }, ...history.data.items.map(item => ({ value: item.user_version, label: `${item.user_version} · ${item.user_desc}` }))]} /></Form.Item></Form> :
        <ReadState error={history.status === 'error' && history.error} retry={retryHistory} />}</>}
  </ActionModal>
}

function VersionSlot({ title, version, empty, timestamp, details, children }: {
  title: string; version: Version | null; empty: string; timestamp?: string | null; details?: ReactNode; children?: ReactNode
}) {
  return <div className="account-version-slot">
    <h3>{title}</h3>
    <strong className={version ? 'account-slot-version account-detail-mono' : 'account-slot-version subtle'}>
      {version ? version.user_version || '—' : '暂无版本'}
    </strong>
    <p className="subtle account-slot-description" title={version?.user_desc || undefined}>{version ? version.user_desc : empty}</p>
    {timestamp && <p className="subtle account-detail-mono">{new Date(timestamp).toLocaleString('zh-CN')}</p>}
    {details && <div className="account-slot-details">{details}</div>}
    <div className="account-slot-actions">{children}</div>
  </div>
}

type FeedbackProps = { path: ApiPath; version: Version }

function Screenshots({ path, version, collapsible }: FeedbackProps & { collapsible?: boolean }) {
  return <AuditScreenshots base={path} versionId={version.id} auditId={version.audit_id}
    count={version.stage === 'audit_fail' ? version.audit_screenshot_count : 0} collapsible={collapsible} />
}

function VersionStatus({ path, version, audit }: FeedbackProps & { audit: boolean }) {
  const [showReason, setShowReason] = useState(false)
  const stage = audit && ['released', 'superseded', 'audit_expired'].includes(version.stage) ? 'audit_ok' : version.stage
  const label = stage === 'committed' && version.audit_id !== '0' ? '已撤回审核' : stages[stage] ?? stage
  const tag = <Tag color={stageColors[stage]}>{label}</Tag>
  if (audit || stage !== 'audit_fail') return tag
  const reason = version.audit_reason?.trim()
  return <Space size={6} wrap>
    {tag}
    {reason || version.audit_screenshot_count > 0 ? <>
      <Button size="small" type="link" className="plain-action" onClick={() => setShowReason(true)}>查看原因</Button>
      <Modal centered destroyOnHidden open={showReason} title={`驳回原因 · ${version.user_version}`} onCancel={() => setShowReason(false)}
        footer={<Button onClick={() => setShowReason(false)}>关闭</Button>}>
        {reason && <AuditFeedback reason={reason} />}
        <Screenshots path={path} version={version} />
      </Modal>
    </> : <span className="subtle">暂无驳回原因</span>}
  </Space>
}

function PublishTimeoutHint({ startedAt, canAudit }: { startedAt: string; canAudit: boolean }) {
  const deadline = Date.parse(startedAt) + PUBLISH_TIMEOUT_MS
  const [expired, setExpired] = useState(() => Date.now() >= deadline)
  useEffect(() => {
    if (expired) return
    const timer = setTimeout(() => setExpired(true), Math.max(0, deadline - Date.now()))
    return () => clearTimeout(timer)
  }, [deadline, expired])
  return expired && <p className="account-publish-warning">
    发布已超过 60 秒，{canAudit ? '请同步审核' : '请联系有审核权限的成员同步审核'}并核对微信侧线上版本。
  </p>
}

function AutoReleaseStatus({ version }: { version: Version }) {
  if (version.auto_release_status === 'running') return '发布中'
  if (version.auto_release_status === 'success') return <Tag color="success">自动发布成功</Tag>
  if (version.auto_release_status === 'failed') return <>
    <Tag color="error">自动发布失败</Tag>
    {version.auto_release_error && <p className="account-action-error">{version.auto_release_error}</p>}
  </>
  if (!version.auto_release) return '未开启'
  return version.stage === 'auditing' ? '已开启' : '已开启，未执行'
}

function AuditFeedback({ reason, collapsible }: { reason: string; collapsible?: boolean }) {
  if (!reason) return '—'
  const body = DOMPurify.sanitize(reason, {
    ALLOWED_TAGS: ['br', 'p', 'div', 'strong', 'b', 'em', 'i', 'u', 'ul', 'ol', 'li', 'a'],
    ALLOWED_ATTR: ['href'], RETURN_DOM: true,
  })
  if (!body?.textContent.trim()) return '—'
  const content = <div className="account-audit-reason" dangerouslySetInnerHTML={{ __html: body.innerHTML }} />
  if (!collapsible) return content

  // textContent 不保留换行，摘要里用空格分隔各行。
  body.querySelectorAll('br, p, div, li').forEach(node => node.after(' '))
  const preview = body.textContent.replace(/\s+/g, ' ').trim()
  return <details className="account-audit-feedback">
    <summary><span className="account-audit-preview">{preview}</span><span className="account-audit-collapse">收起反馈</span></summary>
    {content}
  </details>
}

function auditFeedbackTime(version: Version) {
  // 重新提审会复用版本记录，审核中的 audited_at 可能来自上一次审核。
  return version.audited_at && version.stage !== 'auditing' && version.stage !== 'committed'
    ? new Date(version.audited_at).toLocaleString('zh-CN') : '—'
}

function Versions({ path, workspace, appid, section, autoRelease }: Omit<Props, 'section'> & { path: ApiPath; section: 'versions' | 'audits' }) {
  const [page, setPage] = useState(1)
  const offset = (page - 1) * PAGE_SIZE
  const [slots, reloadSlots] = useRequest<Slots>(section === 'versions' ? `${path}/slots` : null, { revision: autoRelease.revision })
  const [rows, reloadRows] = useRequest<{ items: Version[]; total: number }>(`${path}/${section}?limit=${PAGE_SIZE}&offset=${offset}`,
    { revision: autoRelease.revision })
  const [action, setAction] = useState<{ kind: Operation; slots: Slots }>()
  const [qrVersion, setQRVersion] = useState<string>()
  const [notice, setNotice] = useState<Notice>()
  const can = (permission: string) => workspace.permissions.includes(permission)
  const canAudit = can('mp.audit')
  const canRelease = can('mp.release')
  function reload() { reloadSlots(); reloadRows() }
  const data = slots.status === 'success' ? slots.data : undefined
  function open(kind: Operation) { if (data) setAction({ kind, slots: data }) }
  function autoReleaseSetting(version: Version) {
    return version.stage === 'auditing' && canRelease
      ? <Switch size="small" aria-label={`版本 ${version.user_version} 的自动发布`} checked={version.auto_release}
        loading={autoRelease.saving} disabled={autoRelease.saving} onChange={checked => {
          setNotice(undefined)
          void autoRelease.save(version, checked)
        }} />
      : <AutoReleaseStatus version={version} />
  }
  const audits = section === 'audits'
  const publishing = data?.approved?.auto_release_status === 'running'
  const latestNotice = notice ?? autoRelease.notice
  const feedback = <p className={`account-action-feedback${latestNotice?.error ? ' account-action-error' : ''}`}
    role={latestNotice?.error ? 'alert' : 'status'}>{latestNotice?.text}</p>
  return <>
    {!audits && <section className="panel account-table-panel">
      <PanelHeading title="当前版本" action={canAudit && <Button disabled={!data} onClick={() => open('sync')}>同步审核</Button>} />
      {data ? <div className="account-version-slots account-table-body">
        <VersionSlot title="体验版" version={data.trial} timestamp={data.trial?.committed_at} empty="从代码模板提交体验版。"
          details={<>
            <Button size="small" type="link" className="plain-action" disabled={!data.trial} onClick={() => setQRVersion(data.trial?.id)}>体验二维码</Button>
            {data.trial?.stage === 'audit_fail' && (data.trial.audit_reason?.trim() || data.trial.audit_screenshot_count > 0) && <>
              <div className="account-action-error">审核驳回</div>
              {data.trial.audit_reason?.trim() && <AuditFeedback reason={data.trial.audit_reason} />}
              <Screenshots path={path} version={data.trial} />
            </>}
          </>}>
          {can('mp.code.commit') && <Button size="small" type="primary" onClick={() => open('commit')}>提交代码</Button>}
          {canAudit && <Button size="small" disabled={!data.trial || !!data.auditing} onClick={() => open('audit')}>提交审核</Button>}
        </VersionSlot>
        <VersionSlot title="审核中" version={data.auditing} empty="当前没有进行中的审核。"
          details={data.auditing && <Space size={8}>自动发布{autoReleaseSetting(data.auditing)}</Space>}>
          {canAudit && <Button size="small" disabled={!data.auditing} onClick={() => open('withdraw')}>撤回审核</Button>}
        </VersionSlot>
        <VersionSlot title="待发布" version={data.approved} timestamp={data.approved?.audited_at} empty="审核通过后可发布。"
          details={data.approved && <>
            {publishing && <PublishTimeoutHint key={data.approved.updated_at} startedAt={data.approved.updated_at} canAudit={canAudit} />}
            {!canRelease && publishing && <AutoReleaseStatus version={data.approved} />}
            {data.approved.auto_release_status === 'failed' && <AutoReleaseStatus version={data.approved} />}
          </>}>
          {canRelease && <Button size="small" type="primary" disabled={!data.approved || publishing} onClick={() => open('release')}>
            {publishing ? '发布中' : '发布版本'}
          </Button>}
        </VersionSlot>
        <VersionSlot title="线上版" version={data.released} timestamp={data.released?.released_at} empty="尚未发布版本。">
          {canRelease && <Button size="small" disabled={!data.released} onClick={() => open('revert')}>回退版本</Button>}
        </VersionSlot>
      </div> : <ReadState error={slots.status === 'error' && slots.error} retry={reloadSlots} />}
      {feedback}
    </section>}
    <section className="panel account-table-panel">
      <PanelHeading title={audits ? '审核记录' : '版本记录'} action={audits &&
        <Link className="account-detail-back account-table-link" to={`${path}/versions`}>版本与发布</Link>} />
      {audits && feedback}
      {rows.status !== 'success' ? <ReadState error={rows.status === 'error' && rows.error} retry={reloadRows} /> :
        <div className="account-table-body"><Table<Version> size="small" tableLayout="fixed" dataSource={rows.data.items} rowKey="id"
          locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={audits ? '尚无审核记录，提交体验版审核后会在这里显示。' : '尚无版本记录，提交代码后会在这里显示。'} /> }}
          pagination={{ current: page, pageSize: PAGE_SIZE, showSizeChanger: false, total: rows.data.total, onChange: setPage, hideOnSinglePage: true }}
          columns={[
            { title: '序号', width: 64, render: (_, _version, index) => offset + index + 1 },
            { title: '版本', width: '11%', dataIndex: 'user_version', className: 'account-detail-mono' },
            { title: audits ? '审核结果' : '状态', width: '13%', render: (_, v) => <VersionStatus path={path} version={v} audit={audits} /> },
            { title: '自动发布', width: '19%', render: (_, v) => autoReleaseSetting(v) },
            ...(audits ? [
              { title: '审核单号', width: '17%', className: 'account-detail-mono', render: (_: unknown, v: Version) => v.audit_id === '0' ? '—' : v.audit_id },
              { title: '微信反馈时间', width: '21%', className: 'account-detail-mono', render: (_: unknown, v: Version) => auditFeedbackTime(v) },
              { title: '微信反馈', render: (_: unknown, v: Version) => <>
                {(v.audit_reason?.trim() || !(v.audit_screenshot_count > 0)) && <AuditFeedback reason={v.audit_reason} collapsible />}
                <Screenshots path={path} version={v} collapsible />
              </> },
            ] : [
              { title: '版本说明', dataIndex: 'user_desc' },
              { title: '创建时间', width: '24%', className: 'account-detail-mono', render: (_: unknown, v: Version) => new Date(v.created_at).toLocaleString() },
            ]),
          ]} /></div>}
    </section>
    {action && <VersionAction action={action.kind} slots={action.slots} path={path} appid={appid} tenantID={workspace.tenant_id} canRelease={canRelease}
      close={() => setAction(undefined)} reload={reload} done={message => {
        if (action.kind === 'commit') setQRVersion(undefined)
        setNotice({ text: message })
      }} />}
    {qrVersion && qrVersion === data?.trial?.id && <QRCode key={qrVersion} path={path} close={() => setQRVersion(undefined)} />}
  </>
}
