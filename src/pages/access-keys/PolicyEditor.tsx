import { useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { DeleteOutlined, PlusOutlined } from '@ant-design/icons'
import { Button, Form, Input, Modal, Space, Typography, type InputRef } from 'antd'
import { focusFormError } from '../../lib/accountForms'
import { api, ApiError, errorText } from '../../lib/api'
import { parseDocument, policiesPath, policyPath, previewKeys, serializeDocument,
  type KeyDocument, type KeyImpact, type KeyPolicy, type KeyStatement, type PolicyCatalog } from '../../lib/keyPolicies'
import { ScriptEditor, type ScriptHandle } from './ScriptEditor'
import { PermissionTree } from './PermissionTree'
import { ImpactTable } from './ImpactTable'
import { useDialogTrigger } from './useDialogTrigger'

type Props = {
  tid: string; catalog: PolicyCatalog; policy?: KeyPolicy; copy?: boolean
  onClose: () => void; onSaved: (policy: KeyPolicy) => void
}
type Fields = { name: string; code: string; remark: string }
type PolicyUpdate = { name: string; remark: string; document: KeyDocument; version: number }
type Pending = { impact: KeyImpact; body: PolicyUpdate }
const blank: KeyStatement = { Effect: 'Allow', Action: [] }

export function PolicyEditor(props: Props) {
  const [copy, setCopy] = useState(props.copy ?? false)
  return <PolicyForm key={String(copy)} {...props} copy={copy} onCopy={() => setCopy(true)} />
}

function PolicyForm({ tid, catalog, policy, copy, onCopy, onClose, onSaved }: Props & { onCopy: () => void }) {
  const editing = policy && !copy
  const readOnly = !!editing && policy.kind !== 'custom'
  const [form] = Form.useForm<Fields>()
  const [rules, setRules] = useState(policy?.document.Statement ?? [blank])
  const [index, setIndex] = useState(0)
  const [text, setText] = useState<string>()
  const script = useRef<ScriptHandle<KeyDocument>>(null)
  const search = useRef<InputRef>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [pending, setPending] = useState<Pending>()
  const trigger = useDialogTrigger(!!pending)
  const active = rules[index]
  function choose(i: number) {
    setIndex(i)
    setError('')
  }
  function change(rule: KeyStatement) {
    setRules(rules.map((item, i) => i === index ? rule : item))
    setError('')
  }
  function visual() {
    if (text === undefined) return
    const value = script.current!.read(true)
    if (!value) return
    setRules(value.Statement.length ? value.Statement : [blank])
    choose(Math.max(0, Math.min(index, value.Statement.length - 1)))
    setText(undefined)
  }
  async function commit({ impact, body }: Pending) {
    const result = await api<KeyPolicy>(policyPath(tid, policy!.code), {
      method: 'PUT', body: { ...body, preview_version: impact.preview_version },
    })
    onSaved(result)
  }
  async function run(operation: () => Promise<void>) {
    if (busy) return
    setError('')
    setBusy(true)
    try { await operation() } catch (cause) {
      setPending(undefined)
      setError(errorText(cause) + (cause instanceof ApiError && cause.code === 409 ? ' 请重新核对策略和关联密钥。' : ''))
    } finally { setBusy(false) }
  }
  function save(values: Fields) {
    if (readOnly || pending) return
    const document = text === undefined ? { Version: '1' as const, Statement: rules } : script.current!.read()
    if (!document) return
    const missing = document.Statement.findIndex(rule => !rule.Action.length)
    if (missing >= 0) {
      flushSync(() => {
        choose(missing)
        setError(`请为第 ${missing + 1} 条语句选择权限`)
      })
      search.current?.focus()
      return
    }
    const fields = { name: values.name.trim(), remark: values.remark, document }
    void run(async () => {
      if (!editing) {
        onSaved(await api<KeyPolicy>(policiesPath(tid), { method: 'POST', body: { code: values.code, ...fields } }))
        return
      }
      const body = { ...fields, version: policy.version }
      const impact = await previewKeys(tid, { mode: 'policy', policy_code: policy.code, ...body })
      if (impact.confirmation_required) setPending({ impact, body })
      else await commit({ impact, body })
    })
  }
  const disabled = busy || !!pending
  return <>
    <Modal open centered width="clamp(920px, 78vw, 1120px)" title={readOnly ? '查看策略' : editing ? '编辑策略' : '创建策略'}
      onCancel={() => !disabled && onClose()} onOk={trigger(() => form.submit())} okText={editing ? '保存' : '创建策略'} cancelText="取消"
      confirmLoading={busy && !pending} okButtonProps={{ disabled }} keyboard={!disabled}
      footer={readOnly ? <Button type="primary" onClick={onCopy}>复制为自定义策略</Button> : undefined}>
      <div className="key-policy-editor" inert={disabled}>
        <Form form={form} className="key-policy-fields" colon={false} onFinish={save} onFinishFailed={({ errorFields }) => focusFormError(form, errorFields[0].name)}
          initialValues={{ name: (policy?.name ?? '') + (copy ? ' 副本' : ''), code: editing ? policy.code : '', remark: policy?.remark ?? '' }}>
          <Form.Item name="name" label="策略名称" rules={[{ required: true, whitespace: true, message: '请输入策略名称' }, { max: 64, message: '名称最多 64 个字符' }]}>
            <Input aria-label="策略名称" readOnly={readOnly} autoFocus={!readOnly} />
          </Form.Item>
          <Form.Item name="code" label="策略代码" rules={editing ? [] : [{ required: true, message: '请输入策略代码' }, { validator: async (_, code: string) => {
            if (!code) return
            if (Array.from(code).length > 64 || /[\s\p{Cc}/?#\\]/u.test(code) || code === '.' || code === '..') throw new Error('策略代码格式不正确')
            if (catalog.items.some(p => p.code.toLowerCase() === code.toLowerCase())) throw new Error('策略代码已存在')
          } }]}>
            <Input aria-label="策略代码" readOnly={!!editing} spellCheck={false} />
          </Form.Item>
          <Form.Item name="remark" label="备注" rules={[{ max: 255, message: '备注最多 255 个字符' }]}>
            <Input aria-label="备注" readOnly={readOnly} />
          </Form.Item>
        </Form>
        <Space.Compact>
          <Button aria-pressed={text === undefined} color={text === undefined ? 'primary' : 'default'} variant="outlined" onClick={visual}>可视化</Button>
          <Button aria-pressed={text !== undefined} color={text !== undefined ? 'primary' : 'default'} variant="outlined" onClick={() => {
            if (text === undefined) { setText(serializeDocument({ Version: '1', Statement: rules })); setError('') }
          }}>脚本</Button>
        </Space.Compact>
        {text !== undefined ? <ScriptEditor ref={script} title="策略权限" text={text} onChange={setText} readOnly={readOnly}
          parse={(raw, draft) => parseDocument(raw, { draft, actions: catalog.actions })} references={[{ title: 'Action', items: catalog.actions }]} /> : <>
          <div className="key-statements">
            <div className="key-statement-list">{rules.map((rule, i) =>
              <Button key={i} aria-pressed={index === i} ref={node => { if (i === index) node?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }) }}
                onClick={() => choose(i)}>语句 {i + 1}<Typography.Text type={rule.Effect === 'Allow' ? 'success' : 'danger'}>
                  {rule.Effect === 'Allow' ? '允许' : '拒绝'} {rule.Action.length}</Typography.Text></Button>)}</div>
            {!readOnly && <Button type="link" icon={<PlusOutlined />} onClick={() => { setRules([...rules, blank]); choose(rules.length) }}>添加语句</Button>}
            <Space>
              <Space.Compact>
                <Button disabled={readOnly} aria-pressed={active.Effect === 'Allow'} color={active.Effect === 'Allow' ? 'primary' : 'default'} variant="outlined"
                  onClick={() => change({ ...active, Effect: 'Allow' })}>允许 Allow</Button>
                <Button disabled={readOnly} aria-pressed={active.Effect === 'Deny'} className="key-deny" onClick={() => change({ ...active, Effect: 'Deny' })}>拒绝 Deny</Button>
              </Space.Compact>
              {!readOnly && rules.length > 1 && <Button aria-label="移除当前语句" type="text" icon={<DeleteOutlined />} onClick={() => {
                setRules(rules.filter((_, i) => i !== index)); choose(Math.min(index, rules.length - 2))
              }} />}
            </Space>
          </div>
          <PermissionTree key={index} catalog={catalog} rule={active} readOnly={readOnly} searchRef={search} onChange={Action => change({ ...active, Action })} />
        </>}
        <div aria-live="polite" style={{ minHeight: 22 }}><Typography.Text type="danger">{error}</Typography.Text></div>
      </div>
    </Modal>
    {pending && <Modal open centered width={920} title="确认策略变更" cancelText="取消" okText="确认保存" confirmLoading={busy}
      styles={{ body: { maxHeight: '65vh', overflow: 'auto' } }} onCancel={() => !busy && setPending(undefined)} onOk={() => run(() => commit(pending))}>
      <p>变更将影响所有绑定此策略的密钥。已签发的微信令牌在到期前仍可能有效。</p>
      <ImpactTable items={pending.impact.keys} actions={catalog.actions} />
    </Modal>}
  </>
}
