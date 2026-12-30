import { useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { PlusOutlined } from '@ant-design/icons'
import { Button, Form, Input, Modal, Radio, Space, Typography, type InputRef } from 'antd'
import { createAccessKey, type Credentials } from '../../lib/accessKeys'
import { focusFormError } from '../../lib/accountForms'
import { api, ApiError, errorText } from '../../lib/api'
import { parseBindings, previewKeys, ScriptError, serializeBindings, type KeyBinding, type KeyImpact,
  type KeyPolicy, type PolicyCatalog, type PolicyKey } from '../../lib/keyPolicies'
import { workspacePath, type WeChatAccount } from '../../lib/model'
import { BindingChoices } from './BindingChoices'
import { ImpactTable } from './ImpactTable'
import { PolicyEditor } from './PolicyEditor'
import { ScriptEditor, type ScriptHandle } from './ScriptEditor'
import { useDialogTrigger } from './useDialogTrigger'

export type BindingDraft = { bindings: KeyBinding[] } & (
  { mode: 'create'; row?: never } | { mode: 'edit' | 'append'; row: PolicyKey }
)
type Props = BindingDraft & {
  tid: string; catalog: PolicyCatalog; accounts: WeChatAccount[]; onChange: (next: KeyBinding[]) => void
  onClose: (created: boolean) => void; onSaved: (pair?: Credentials) => void
}
type Fields = { name: string; permanent: boolean; expires?: string }
const titles = { create: '创建密钥', edit: '编辑密钥', append: '绑定策略' }
const submit = { create: '创建密钥', edit: '保存', append: '确认绑定' }
function errorMessage(cause: unknown) {
  return errorText(cause) + (cause instanceof ApiError && cause.code === 409 ? ' 请重新核对密钥和策略。' : '')
}

function requestBody(mode: BindingDraft['mode'], row: PolicyKey | undefined, fields: Fields, bindings: KeyBinding[]) {
  if (mode === 'append') return { mode, key_id: row!.id, version: row!.version, bindings }
  const name = fields.name.trim()
  if (!name || !fields.permanent && !fields.expires) return
  const expires_at = fields.permanent ? null : new Date(fields.expires!).toISOString()
  return row ? { mode: 'replace' as const, key_id: row.id, version: row.version, name, expires_at, bindings }
    : { mode: 'create' as const, name, expires_at, bindings }
}
type Change = NonNullable<ReturnType<typeof requestBody>>
type Pending = { change: Change; impact: KeyImpact }

function usePreview(tid: string, change?: Change) {
  const [revision, setRevision] = useState(0)
  const [result, setResult] = useState<{ change: Change; impact?: KeyImpact; error?: string }>()
  useEffect(() => {
    if (!change) return
    const controller = new AbortController()
    const timer = window.setTimeout(async () => {
      try {
        const impact = await previewKeys(tid, change, controller.signal)
        if (!controller.signal.aborted) setResult({ change, impact })
      } catch (cause) {
        if (!controller.signal.aborted) setResult({ change, error: errorMessage(cause) })
      }
    }, 240)
    return () => { window.clearTimeout(timer); controller.abort() }
  }, [tid, change, revision])
  function retry() {
    setResult(undefined)
    setRevision(value => value + 1)
  }
  return { ...(result?.change === change ? result : undefined), retry }
}

export function BindingEditor({ tid, mode, row, catalog, accounts, bindings, onChange, onClose, onSaved }: Props) {
  const [form] = Form.useForm<Fields>()
  const [fields, setFields] = useState<Fields>(() => {
    const date = row?.expires_at && new Date(row.expires_at)
    return { name: row?.name ?? '', permanent: row?.expires_at === null,
      expires: date ? new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 19) : undefined }
  })
  const [current, setCurrent] = useState(bindings[0]?.policy_code)
  const [text, setText] = useState<string>()
  const script = useRef<ScriptHandle<KeyBinding[]>>(null)
  const policySearch = useRef<InputRef>(null)
  const accountSearch = useRef<InputRef>(null)
  const [creating, setCreating] = useState(false)
  const [created, setCreated] = useState<KeyPolicy[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [pending, setPending] = useState<Pending>()
  const [detail, setDetail] = useState<KeyImpact>()
  const active = bindings.find(b => b.policy_code === current) ?? bindings[0]
  const names = new Map(accounts.map(a => [a.appid, a.nick_name]))
  const { items, scope } = useMemo(() => {
    const existing = new Map(row?.bindings.map(b => [b.policy_code, b.appids]))
    const available = new Set(accounts.filter(a => a.auth_status === 1).map(a => a.appid))
    const items = [...created, ...catalog.items].filter(p =>
      p.kind === 'legacy' ? mode === 'edit' && existing.has(p.code) : mode !== 'append' || !existing.has(p.code))
    // 迁移和授权失效的账号只允许保留原有的策略、账号对。
    const scope = new Map<string, Set<string>>()
    for (const p of items) {
      const old = existing.get(p.code) ?? []
      if (p.kind === 'legacy') scope.set(p.code, new Set(old))
      else scope.set(p.code, old.some(id => !available.has(id)) ? new Set([...available, ...old]) : available)
    }
    return { items, scope }
  }, [accounts, catalog, created, mode, row])
  const change = useMemo(() => {
    try {
      const next = text === undefined ? bindings : parseBindings(text, { scope })
      if (next.length && next.every(b => b.appids.length)) return requestBody(mode, row, fields, next)
    } catch (cause) {
      if (!(cause instanceof ScriptError)) throw cause
    }
  }, [bindings, fields, mode, row, scope, text])
  const preview = usePreview(tid, busy || pending ? undefined : change)
  const appids = new Set(change?.bindings.flatMap(b => b.appids))
  const affected = preview.impact?.keys.flatMap(k => k.accounts) ?? []
  const denied = affected.filter(a => Object.keys(a.denied_by).length).length
  const changed = affected.filter(a => a.added.length || a.removed.length).length
  const disabled = busy || !!pending || creating || !!detail
  const path = `${workspacePath(tid)}/access-keys` as const

  function update(next: KeyBinding[]) {
    onChange(next)
    setError('')
  }
  function visual() {
    if (text === undefined) return true
    const next = script.current!.read(true)
    if (!next) return false
    update(next)
    setText(undefined)
    return true
  }
  async function save(confirmed?: Pending) {
    if (busy || creating || detail || pending && !confirmed) return
    if (!confirmed && text !== undefined && !script.current!.read()) return
    const draft = confirmed?.change ?? change
    if (!draft) {
      const missing = bindings.find(b => !b.appids.length)
      if (missing) {
        flushSync(() => setCurrent(missing.policy_code))
        setError('请为「' + missing.policy_code + '」选择微信账号')
        accountSearch.current?.focus()
      } else {
        setError('请至少选择一条策略')
        policySearch.current?.focus()
      }
      return
    }
    setBusy(true)
    setError('')
    try {
      const impact = confirmed?.impact ?? preview.impact ?? await previewKeys(tid, draft)
      if (!confirmed && impact.confirmation_required) {
        setPending({ change: draft, impact })
        return
      }
      const body = { bindings: draft.bindings, preview_version: impact.preview_version }
      if (draft.mode === 'create') {
        onSaved(await createAccessKey(path, { ...body, name: draft.name, expires_at: draft.expires_at }))
      } else {
        if (draft.mode === 'append') {
          await api(`${path}/${draft.key_id}/bindings`, { method: 'POST', body: { ...body, version: draft.version } })
        } else {
          await api(`${path}/${draft.key_id}`, { method: 'PUT', body: { ...body, name: draft.name, expires_at: draft.expires_at, version: draft.version } })
        }
        onSaved()
      }
    } catch (cause) {
      setPending(undefined)
      preview.retry()
      setError(errorMessage(cause))
    } finally { setBusy(false) }
  }
  const full = pending?.impact ?? detail
  const trigger = useDialogTrigger(creating || !!full)
  return <>
    <Modal open centered width="clamp(920px, 78vw, 1120px)" title={titles[mode]} keyboard={!disabled}
      onCancel={() => !disabled && onClose(!!created.length)} onOk={trigger(() => !disabled && form.submit())}
      okText={submit[mode]} cancelText="取消" okButtonProps={{ disabled }} confirmLoading={busy && !pending}
      footer={buttons => <div className="key-bind-footer">
        {preview.error ? <Button type="link" disabled={disabled} onClick={() => { setError(''); preview.retry() }}>重试预览</Button> :
          <Button type="link" disabled={disabled || !preview.impact} onClick={trigger(() => setDetail(preview.impact))}>生效权限</Button>}
        <div className="key-bind-status" aria-live="polite">
          {error || preview.error ? <Typography.Text type="danger">{error || preview.error}</Typography.Text> :
            <Space>{!!denied && <Typography.Text type="danger">{denied} 个账号含拒绝</Typography.Text>}
              {!!changed && <Typography.Text>{changed} 个账号权限变化</Typography.Text>}</Space>}
        </div>
        <div>{buttons}</div>
      </div>}>
      <div className="key-policy-editor key-binding-editor" inert={disabled}>
        <Form className="key-binding-fields" form={form} colon={false} initialValues={fields} onFinish={() => void save()}
          onValuesChange={changed => { setFields(previous => ({ ...previous, ...changed })); setError('') }}
          onFinishFailed={({ errorFields }) => focusFormError(form, errorFields[0].name)}>
          {mode !== 'append' && <>
            <Form.Item name="name" label="密钥名称" rules={[{ required: true, whitespace: true, message: '请输入密钥名称' }]}>
              <Input aria-label="密钥名称" maxLength={64} autoFocus />
            </Form.Item>
            <Form.Item name="permanent" label="有效期">
              <Radio.Group options={[{ label: '指定过期时间', value: false }, { label: '永不过期', value: true }]} />
            </Form.Item>
            {!fields.permanent && <Form.Item name="expires" rules={[
              { required: true, message: '请选择过期时间' },
              { validator: async (_, value) => { if (value && Date.parse(value) <= Date.now()) throw new Error('过期时间须晚于当前时间') } },
            ]}><Input aria-label="过期时间" type="datetime-local" step={1} /></Form.Item>}
          </>}
        </Form>
        <div className="key-binding-bar">
          <Space.Compact>
            <Button aria-pressed={text === undefined} color={text === undefined ? 'primary' : 'default'} variant="outlined" onClick={visual}>可视化</Button>
            <Button aria-pressed={text !== undefined} color={text !== undefined ? 'primary' : 'default'} variant="outlined"
              onClick={() => { if (text === undefined) { setText(serializeBindings(bindings)); setError('') } }}>脚本</Button>
          </Space.Compact>
          {mode === 'append' ? <Space><strong>{row.name}</strong>已绑定 {row.bindings.length} 条策略</Space> :
            <Space>{row?.access_key}<Button type="link" icon={<PlusOutlined />} onClick={trigger(() => { if (visual()) setCreating(true) })}>创建策略</Button></Space>}
        </div>
        {text === undefined ? <BindingChoices key={created.length} catalog={{ ...catalog, items }} scope={scope} accounts={accounts}
          bindings={bindings} active={active} choose={setCurrent} onChange={update} policySearch={policySearch} accountSearch={accountSearch} /> :
          <ScriptEditor ref={script} title="绑定策略" text={text} onChange={raw => { setText(raw); setError('') }}
            parse={(raw, draft) => parseBindings(raw, { draft, scope })} references={[
              { title: 'policy_code', items },
              { title: 'appids', items: accounts.filter(a => a.auth_status === 1 || items.some(p => scope.get(p.code)?.has(a.appid)))
                .map(a => ({ name: a.nick_name, code: a.appid })) },
            ]} />}
        <div className="key-binding-preview" aria-live="polite">
          {preview.impact && <ImpactTable items={preview.impact.keys.map(k => ({ ...k, accounts: k.accounts.filter(a => appids.has(a.appid)) }))}
            actions={catalog.actions} names={names} compact />}
        </div>
      </div>
    </Modal>
    {creating && <PolicyEditor tid={tid} catalog={{ ...catalog, items: [...created, ...catalog.items] }} onClose={() => setCreating(false)}
      onSaved={policy => {
        setCreated([policy, ...created])
        update([...bindings, { policy_code: policy.code, appids: [] }])
        setCurrent(policy.code)
        setCreating(false)
      }} />}
    {full && <Modal open centered width={920} title={pending ? '确认密钥权限变更' : '生效权限'}
      onCancel={() => { if (!busy) { setDetail(undefined); setPending(undefined) } }} styles={{ body: { maxHeight: '65vh', overflow: 'auto' } }}
      footer={pending ? undefined : <Button onClick={() => setDetail(undefined)}>关闭</Button>}
      onOk={() => pending && void save(pending)} cancelText="取消" okText="确认保存" confirmLoading={busy}>
      {pending && <p>以下权限将立即生效。{full.keys.some(k => k.accounts.some(a => a.added.includes('wechat:GetAccessToken'))) &&
        '获得微信令牌后，服务可直接调用账号已授权的微信接口。'}</p>}
      <ImpactTable items={full.keys} actions={catalog.actions} names={names} />
    </Modal>}
  </>
}
