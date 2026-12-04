import { useEffect, useState } from 'react'
import { Alert, Button, Form, Input, Modal, Space, Spin, Tabs } from 'antd'
import { Link } from 'react-router-dom'
import { api, errorText } from '../lib/api'
import type { Account } from '../lib/model'
import { Brand } from '../ui'

type Mode = 'sms' | 'password' | 'recover'
interface Challenge { captcha_id: string; image: string }
interface AuthFields { phone: string; code?: string; password?: string; confirm?: string }

const phoneRules = [{ required: true, message: '请输入手机号' }, { pattern: /^1[3-9]\d{9}$/, message: '请输入有效的手机号' }]

interface Props {
  recovery: boolean
  account: Account | null
  onLogin: (account: Account) => void
  onReset: () => void
  onNicknameChange?: (nickname: string) => void
  banner?: string
}

export function Auth({ recovery, account, onLogin, onReset, onNicknameChange, banner }: Props) {
  const [tab, setTab] = useState<'sms' | 'password'>('sms')
  const mode: Mode = recovery ? 'recover' : tab
  const [form] = Form.useForm<AuthFields>()
  const [captchaForm] = Form.useForm<{ value: string }>()
  const [pendingPhone, setPendingPhone] = useState<string>()
  const [challenge, setChallenge] = useState<Challenge>()
  const [captchaError, setCaptchaError] = useState('')
  const [challengeLoading, setChallengeLoading] = useState(false)
  const [sending, setSending] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<{ type: 'error' | 'info'; text: string }>()
  const [seconds, setSeconds] = useState(0)

  useEffect(() => {
    if (!seconds) return
    const interval = window.setTimeout(() => setSeconds(seconds - 1), 1000)
    return () => window.clearTimeout(interval)
  }, [seconds])

  async function loadCaptcha() {
    setChallengeLoading(true)
    setChallenge(undefined)
    captchaForm.resetFields()
    try {
      setChallenge(await api<Challenge>('/auth/captcha'))
    } catch (error) {
      setCaptchaError(errorText(error))
    } finally {
      setChallengeLoading(false)
    }
  }

  async function openCaptcha() {
    const { phone } = await form.validateFields(['phone'])
    setPendingPhone(phone)
    setCaptchaError('')
    await loadCaptcha()
  }

  async function sendCode({ value }: { value: string }) {
    if (!challenge || !pendingPhone || sending) return
    setSending(true)
    setCaptchaError('')
    try {
      await api('/auth/sms-code', {
        method: 'POST', body: {
          phone: pendingPhone, scene: recovery ? 'reset_password' : 'login',
          captcha_id: challenge.captcha_id, captcha_value: value,
        },
      })
      setSeconds(60)
      setPendingPhone(undefined)
      setNotice({ type: 'info', text: recovery ? '如果这个手机号可以重置密码，你将收到验证码。' : '验证码已发送。' })
      form.getFieldInstance('code')?.focus()
    } catch (error) {
      setCaptchaError(errorText(error))
      await loadCaptcha()
    } finally {
      setSending(false)
    }
  }

  async function submit(values: AuthFields) {
    if (busy) return
    setBusy(true)
    setNotice(undefined)
    try {
      if (recovery) {
        await api('/auth/password', { method: 'POST', body: { phone: values.phone, code: values.code, new_password: values.password } })
        onReset()
      } else {
        const body = mode === 'password' ? { phone: values.phone, password: values.password } : { phone: values.phone, code: values.code }
        onLogin(await api<Account>(mode === 'password' ? '/auth/login/password' : '/auth/login/sms', { method: 'POST', body }))
      }
    } catch (error) {
      setNotice({ type: 'error', text: errorText(error) })
    } finally {
      setBusy(false)
    }
  }

  const isPassword = mode !== 'sms'
  const title = recovery ? account ? account.has_password ? '修改密码' : '设置密码' : '重置密码' : '登录微信工作台'
  return <div className="login-layout">
    <aside className="login-identity"><Brand /><div className="login-statement">
      <h1>管理你的<br />微信公众号和小程序</h1><p>集中查看微信账号、管理团队并发布小程序。</p>
    </div></aside>
    <main className="login-main"><div className="login-form">
      {recovery && account && onNicknameChange ? <>
        <h2>账号安全</h2>
        <NicknameForm nickname={account.nickname ?? ''} onSaved={onNicknameChange} />
        <h3 className="account-password-title">{title}</h3>
      </> : <h2>{title}</h2>}
      {!recovery && <Tabs activeKey={tab} onChange={key => {
        setTab(key === 'password' ? 'password' : 'sms')
        form.resetFields(['code', 'password'])
        setNotice(undefined)
      }} items={[{ key: 'sms', label: '短信登录' }, { key: 'password', label: '密码登录' }]} />}
      <Form form={form} layout="vertical" requiredMark={false} initialValues={{ phone: recovery ? account?.phone : undefined }} onFinish={submit}>
        <Form.Item name="phone" label="手机号" rules={phoneRules}>
          <Input inputMode="tel" autoComplete="tel" maxLength={11} readOnly={Boolean(recovery && account)} placeholder="请输入手机号" />
        </Form.Item>
        {mode !== 'password' && <Form.Item name="code" label="短信验证码" rules={[{ required: true, message: '请输入短信验证码' }]}>
          <Input inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="请输入验证码" suffix={
            <Button type="link" size="small" disabled={seconds > 0} onClick={() => void openCaptcha().catch(() => undefined)}>{seconds > 0 ? `${seconds} 秒后重试` : '获取验证码'}</Button>
          } />
        </Form.Item>}
        {isPassword && <Form.Item name="password" label={recovery ? '新密码' : '密码'} rules={[
          { required: true, message: '请输入密码' },
          ...(recovery ? [{ validator: async (_: unknown, value?: string) => {
            if (value && (new TextEncoder().encode(value).length < 6 || new TextEncoder().encode(value).length > 72)) throw new Error('请使用 6 到 72 字节的密码')
          } }] : []),
        ]}>
          <Input.Password autoComplete={recovery ? 'new-password' : 'current-password'} placeholder="请输入密码" />
        </Form.Item>}
        {recovery && <Form.Item name="confirm" label="确认密码" dependencies={['password']} rules={[
          { required: true, message: '请再次输入密码' },
          ({ getFieldValue }) => ({ validator: async (_, value) => { if (value && value !== getFieldValue('password')) throw new Error('两次输入的密码不一致') } }),
        ]}><Input.Password autoComplete="new-password" /></Form.Item>}
        <Button type="primary" htmlType="submit" block loading={busy}>{recovery ? '保存并重新登录' : '登录'}</Button>
      </Form>
      <div className="login-links">{recovery ? <Link to={account ? '/' : '/login'}>{account ? '返回工作台' : '返回登录'}</Link> :
        tab === 'password' ? <Link to="/password">忘记密码</Link> : <span>首次使用时，验证手机号即可创建账号。</span>}</div>
      <div className="login-feedback" aria-live="polite">{notice ? <Alert type={notice.type} title={notice.text} showIcon /> : banner && <Alert type="info" title={banner} showIcon />}</div>
    </div></main>
    <Modal centered title="图形验证码" open={pendingPhone !== undefined} onCancel={() => setPendingPhone(undefined)}
      okText="发送验证码" cancelText="取消" onOk={() => captchaForm.submit()} confirmLoading={sending} okButtonProps={{ disabled: !challenge || challengeLoading }}>
      <Form form={captchaForm} layout="vertical" onFinish={sendCode}>
        <Space className="captcha-row">
          {challengeLoading ? <Spin /> : challenge && <img width="144" height="46" alt="图形验证码" src={`data:image/png;base64,${challenge.image}`} />}
          <Button onClick={() => { setCaptchaError(''); void loadCaptcha() }} disabled={sending || challengeLoading}>换一张</Button>
        </Space>
        <Form.Item name="value" label="输入图中的字符" rules={[{ required: true, message: '请输入图形验证码' }]}><Input autoComplete="off" /></Form.Item>
        {captchaError && <Alert type="error" title={captchaError} showIcon />}
      </Form>
    </Modal>
  </div>
}

function NicknameForm({ nickname, onSaved }: { nickname: string; onSaved: (nickname: string) => void }) {
  const [form] = Form.useForm<{ nickname: string }>()
  const [saving, setSaving] = useState(false)
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string }>()

  async function save({ nickname }: { nickname: string }) {
    setSaving(true)
    setFeedback(undefined)
    try {
      const result = await api<{ nickname: string }>('/auth/nickname', { method: 'PUT', body: { nickname } })
      form.setFieldsValue(result)
      onSaved(result.nickname)
      setFeedback({ type: 'success', text: result.nickname ? '昵称已保存。' : '昵称已清除。' })
    } catch (error) {
      setFeedback({ type: 'error', text: errorText(error) })
    } finally {
      setSaving(false)
    }
  }

  return <Form form={form} layout="vertical" requiredMark={false} disabled={saving}
    initialValues={{ nickname }} onFinish={save} onValuesChange={() => setFeedback(undefined)}>
    <Form.Item name="nickname" label="昵称" extra="官网登录后会显示昵称。最多 40 个字符，留空可清除。">
      <Input placeholder="输入昵称" />
    </Form.Item>
    <Button htmlType="submit" loading={saving}>保存昵称</Button>
    <div className="login-feedback" aria-live="polite">
      {feedback && <Alert type={feedback.type} title={feedback.text} showIcon />}
    </div>
  </Form>
}
