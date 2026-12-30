import { ArrowRightOutlined } from '@ant-design/icons'
import { Alert, Button, Checkbox, Descriptions, Empty, Form, Input, Modal, Radio, Select } from 'antd'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, ApiError, errorText } from '../lib/api'
import { focusFormError } from '../lib/accountForms'
import {
  registrationAttemptsPath, registrationResultPath, type RegistrationAttempt, type RegistrationConflict,
  type RegistrationKind, type RegistrationSource, type RegistrationStart,
} from '../lib/miniProgramRegistration'
import { workspacePath, type Account, type WorkspaceDetail } from '../lib/model'
import { useRequest } from '../lib/useRequest'
import { AccountIdentity, Loading, RequestError } from '../ui'

export const modes = {
  enterprise: { title: '企业注册', heading: '企业主体信息', step: '法人核验', subject: '企业名称',
    intro: '企业和个体工商户提交资料后，由法人在微信完成核验。',
    notice: '请通知法人在 24 小时内查看微信消息，完成身份核验。' },
  personal: { title: '个人注册', heading: '个人微信信息', step: '本人核验', subject: '微信号',
    intro: '适用于个人开发者。填写微信号，由本人扫码完成身份核验。',
    notice: '普通个人小程序无法绑定微信支付商户号。请在 24 小时内完成核验。' },
  official: { title: '复用公众号主体', heading: '选择来源账号', step: '管理员确认', subject: '来源账号',
    intro: '使用已认证的公众号或服务号，由账号管理员扫码确认。',
    notice: '由所选账号管理员扫码确认，复用主体资料。新小程序的认证需另行办理。' },
}
export const registrationKinds = Object.keys(modes) as RegistrationKind[]

function RegistrationArt({ kind }: { kind: RegistrationKind }) {
  return <svg width="79" height="58" viewBox="0 0 90 66" fill="none" aria-hidden>
    <ellipse cx="41" cy="58" rx="35" ry="5" fill="currentColor" opacity=".08" />
    <circle cx="42" cy="31" r="29" fill="currentColor" opacity=".09" />
    <g stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M7 21h6m-3-3v6m62-13h8m-4-4v8" opacity=".56" /><circle cx="79" cy="36" r="1.6" opacity=".45" />
      {kind === 'enterprise' && <>
        <path d="M11 56h63M20 55V17l26-9 10 6v42" fill="white" />
        <path d="M46 9v47h10V14z" fill="currentColor" opacity=".22" />
        <path d="M26 23l13-4m-13 12 13-4m-13 12 13-4M27 56V46l10-2v12" strokeWidth="2.7" />
        <path d="M47 32l21-5v29H47z" fill="white" /><path d="M53 37h9m-9 6h9m-9 6h9" />
      </>}
      {kind === 'personal' && <>
        <rect x="22" y="9" width="41" height="48" rx="7" transform="rotate(-9 42 33)" fill="currentColor" opacity=".22" />
        <rect x="24" y="11" width="40" height="46" rx="6" fill="white" />
        <path d="M37 11V7h14v4" strokeWidth="3" /><circle cx="44" cy="28" r="7" fill="currentColor" fillOpacity=".16" />
        <path d="M31 47c1-13 25-13 26 0z" fill="currentColor" fillOpacity=".16" /><path d="M16 32h-4m4 6h-7" />
      </>}
      {kind === 'official' && <>
        <rect x="17" y="11" width="39" height="45" rx="6" fill="currentColor" fillOpacity=".16" transform="rotate(-9 35 34)" />
        <rect x="24" y="9" width="41" height="47" rx="6" fill="white" /><path d="M32 41h23m-23 7h15" />
        <path d="M40 31h-8l-1 4-2-6c-3-10 14-15 20-7" fill="currentColor" fillOpacity=".16" />
        <path d="M58 34l1 4-6-3c-15 2-15-14-3-14 11 0 14 8 8 13Z" fill="white" /><path d="M48 28h.3m5 0h.3" strokeWidth="2.6" />
      </>}
      <circle cx="65" cy="50" r="11" fill="currentColor" stroke="white" strokeWidth="2" />
      <path d="M60.5 50l3 3 6-6" stroke="white" strokeWidth="2.2" />
    </g>
  </svg>
}

export function RegistrationChoices({ choose }: { choose: (kind: RegistrationKind) => void }) {
  return <div className="registration-choices">{registrationKinds.map(kind =>
    <button type="button" key={kind} className={kind} onClick={() => choose(kind)}>
      <RegistrationArt kind={kind} /><ArrowRightOutlined aria-hidden />
      <strong>{modes[kind].title}</strong><span className="subtle">{modes[kind].intro}</span>
    </button>)}</div>
}

const codeTypes = [
  { value: 1, label: '统一社会信用代码', length: 18, pattern: /^[A-Z0-9]{18}$/i },
  { value: 2, label: '组织机构代码', length: 9, pattern: /^[A-Z0-9]{8}-?[A-Z0-9]$/i },
  { value: 3, label: '营业执照注册号', length: 15, pattern: /^\d{15}$/ },
]
const required = { required: true, whitespace: true, message: '请填写此项' }
const wechatRules = [required, { pattern: /^\s*[A-Za-z][A-Za-z0-9_-]{5,19}\s*$/, message: '微信号需以字母开头，由 6 至 20 位字母、数字、下划线或短横线组成' }]
type Draft = { name: string; code: string; code_type: number; legal_persona_name: string; legal_persona_wechat: string; wxuser: string }

function EnterpriseFields() {
  return <>
    <div className="registration-company">
      <Form.Item name="name" label="企业或个体工商户名称" rules={[required]}>
        <Input placeholder="与营业执照登记信息一致" maxLength={60} autoFocus />
      </Form.Item>
      <div>
        <label htmlFor="code" className="registration-label">企业代码</label>
        <div className="registration-code">
          <Form.Item name="code_type" initialValue={1}><Select aria-label="代码类型" options={codeTypes} /></Form.Item>
          <Form.Item name="code" dependencies={['code_type']} rules={[required, ({ getFieldValue }) => ({
            async validator(_, value?: string) {
              const type = codeTypes[getFieldValue('code_type') - 1]
              const code = value?.trim()
              if (code && !type.pattern.test(code)) {
                throw new Error(`请填写 ${type.length} 位${type.label}`)
              }
            },
          })]}><Input maxLength={18} placeholder="填写对应的企业代码" /></Form.Item>
        </div>
      </div>
      <Form.Item name="legal_persona_name" label="法人姓名" rules={[required]}>
        <Input placeholder="与微信实名信息一致" maxLength={60} />
      </Form.Item>
      <Form.Item name="legal_persona_wechat" label="法人微信号" rules={wechatRules}>
        <Input placeholder="请勿填写手机号或昵称" maxLength={60} />
      </Form.Item>
    </div>
    <p className="subtle">无字号个体工商户请按「个体户 + 法人姓名」填写名称，例如「个体户张三」。</p>
  </>
}

export function RegistrationForm({ workspace, actor, kind, onStarted, cancel }: {
  workspace: WorkspaceDetail; actor: Account; kind: RegistrationKind
  onStarted: (attempt: RegistrationAttempt) => void; cancel: () => void
}) {
  const tid = workspace.tenant_id
  const official = kind === 'official'
  const [form] = Form.useForm<Draft>()
  const [draft, setDraft] = useState<Draft>()
  const [search, setSearch] = useState('')
  const [source, setSource] = useState<RegistrationSource>()
  const [conflict, setConflict] = useState<RegistrationConflict>()
  const [ack, setAck] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pending = useRef<{ controller: AbortController; tab?: Window | null }>(undefined)
  const [sources, reload] = useRequest<{ items: RegistrationSource[] }>(
    official ? `${workspacePath(tid)}/mini-program-registration-sources` : null)
  const query = search.trim().toLowerCase()
  const visible = sources.status === 'success' ? sources.data.items.filter(item =>
    item.nick_name.toLowerCase().includes(query) || item.appid.toLowerCase().includes(query)) : []
  const ready = !official || visible.some(item => item.appid === source?.appid)
  const review = official && conflict?.kind === 'review_required' && conflict.own_attempt && !!conflict.attempt_id

  useEffect(() => () => {
    pending.current?.controller.abort()
    pending.current?.tab?.close()
  }, [])

  function edit() {
    if (busy) return
    setDraft(undefined)
    setConflict(undefined)
    setAck(false)
    setError('')
  }

  async function start() {
    if (!draft || pending.current) return
    setError('')
    const tab = official ? window.open('', '_blank') : null
    if (official && !tab) {
      setError('浏览器阻止了新标签页。请允许弹出窗口后重试。')
      return
    }
    if (tab) tab.opener = null
    const controller = new AbortController()
    pending.current = { tab, controller }
    setBusy(true)
    try {
      const body = official ? { kind, source_appid: source?.appid, return_origin: window.location.origin,
        ...(review && ack ? { acknowledge_attempt_id: conflict.attempt_id } : {}) }
        : kind === 'personal' ? { kind, wxuser: draft.wxuser.trim() }
        : { kind, name: draft.name.trim(), code: draft.code.trim(), code_type: draft.code_type,
            legal_persona_name: draft.legal_persona_name.trim(), legal_persona_wechat: draft.legal_persona_wechat.trim() }
      const result = await api<RegistrationStart>(registrationAttemptsPath(tid), { method: 'POST', signal: controller.signal, body })
      if (controller.signal.aborted) return
      if ('conflict' in result) {
        tab?.close()
        setConflict(result.conflict)
        setAck(false)
        return
      }
      if (tab && !tab.closed && result.url) tab.location.replace(result.url)
      else tab?.close()
      pending.current = undefined
      onStarted(result.attempt)
    } catch (cause) {
      if (!controller.signal.aborted) {
        tab?.close()
        setError(errorText(cause))
        if (official && cause instanceof ApiError && cause.code === 422) {
          setSource(undefined)
          reload()
        }
      }
    } finally {
      if (!controller.signal.aborted) {
        pending.current = undefined
        setBusy(false)
      }
    }
  }

  return <>
    <Form className="registration-picker" form={form} layout="vertical" autoComplete="off" onFinish={values => { if (ready) setDraft(values) }}
      onFinishFailed={({ errorFields }) => focusFormError(form, errorFields[0].name)}>
      <h2>{modes[kind].heading}</h2>
      {kind === 'enterprise' ? <EnterpriseFields /> : kind === 'personal' ? <>
        <Form.Item label="本人微信号" name="wxuser" rules={wechatRules}>
          <Input placeholder="输入要注册小程序的个人微信号" maxLength={60} autoFocus />
        </Form.Item>
        <p className="subtle">提交后生成核验二维码。身份证、人脸和手机号信息由本人在微信内完成验证。</p>
      </> : sources.status === 'loading' ? <Loading /> : sources.status === 'error' ?
        <RequestError error={sources.error} retry={reload} /> : !sources.data.items.length ?
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="当前工作空间没有可用来源。请先授权已认证且开通「快速注册小程序」权限的公众号或服务号。" /> : <>
          <Input autoFocus allowClear aria-label="搜索来源账号" placeholder="搜索名称或 AppID" value={search}
            onChange={event => setSearch(event.target.value)} />
          <div className="registration-options">
            {visible.length ? <Radio.Group value={source?.appid} aria-label="可用公众号或服务号"
              onChange={event => setSource(visible.find(item => item.appid === event.target.value))}>
              {visible.map(item => <Radio key={item.appid} value={item.appid}>
                <strong>{item.nick_name || item.appid}</strong>
                <span className="subtle">{item.service_type === 2 ? '服务号' : '公众号'} · 已认证 · {item.appid}</span>
              </Radio>)}
            </Radio.Group> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="没有匹配的公众号或服务号" />}
          </div>
        </>}
      <Alert type="info" showIcon className="registration-note" title={modes[kind].notice} />
      <div className="registration-actions">
        <Button onClick={cancel}>取消</Button>
        <Button type="primary" htmlType="submit" icon={<ArrowRightOutlined />} iconPlacement="end"
          disabled={!ready}>核对信息</Button>
      </div>
    </Form>
    <Modal centered open={!!draft} title={`确认发起${modes[kind].title}？`} confirmLoading={busy} okText="确认提交" cancelText="返回修改"
      onCancel={edit} onOk={() => void start()} cancelButtonProps={{ disabled: busy }}
      okButtonProps={{ disabled: official && !source || !!conflict && !(review && ack) }}>
      {draft && <Descriptions size="small" column={1}>
        <Descriptions.Item label="工作空间">{workspace.name}</Descriptions.Item>
        <Descriptions.Item label="经办人"><AccountIdentity account={actor} /></Descriptions.Item>
        <Descriptions.Item label="注册方式">{modes[kind].title}</Descriptions.Item>
        {kind === 'enterprise' && <>
          <Descriptions.Item label="企业名称">{draft.name}</Descriptions.Item>
          <Descriptions.Item label={codeTypes[draft.code_type - 1].label}>{draft.code.trim().slice(0, 3)}****{draft.code.trim().slice(-4)}</Descriptions.Item>
          <Descriptions.Item label="法人姓名">{draft.legal_persona_name}</Descriptions.Item>
          <Descriptions.Item label="法人微信号">{draft.legal_persona_wechat}</Descriptions.Item>
        </>}
        {kind === 'personal' && <Descriptions.Item label="本人微信号">{draft.wxuser}</Descriptions.Item>}
        {official && <Descriptions.Item label="来源账号">{source?.nick_name} · {source?.appid}</Descriptions.Item>}
      </Descriptions>}
      {conflict ? <Alert type="warning" showIcon className="registration-note"
        title={review ? '请先到来源公众号后台核对上一笔注册结果。' : '已有申请正在办理，请先核实原申请。'}
        description={<>{conflict.own_attempt && conflict.attempt_id && <Link to={registrationResultPath(tid, conflict.attempt_id)}>查看原申请 {conflict.attempt_id}</Link>}
          {review && <div><Checkbox checked={ack} onChange={e => setAck(e.target.checked)}>我已核对上一笔注册结果</Checkbox></div>}</>} /> :
        <p className="registration-note subtle">提交后，工作空间和平台中有权限的经办人均可查看这笔申请。</p>}
      {error && <Alert type="error" showIcon title={error} className="registration-note" />}
    </Modal>
  </>
}
