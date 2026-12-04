import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import { Alert, Button, Form, Input, Modal, Space, Spin, Tabs } from 'antd'
import { Link, useLocation } from 'react-router-dom'
import { api, ApiError, errorText } from '../lib/api'
import type { Account } from '../lib/model'
import { Brand } from '../ui'

type Mode = 'sms' | 'password' | 'recover'
interface Challenge { captcha_id: string; image: string }
interface AuthFields { phone: string; code?: string; nickname?: string; password?: string; confirm?: string }

const phoneRules = [{ required: true, message: '请输入手机号' }, { pattern: /^1[3-9]\d{9}$/, message: '请输入有效的手机号' }]
const registrationFieldOrder = ['phone', 'code', 'nickname', 'password', 'confirm'] as const

interface Props {
  page: 'login' | 'register' | 'password'
  account: Account | null
  onLogin: (account: Account) => void
  onReset: () => void
  onNicknameChange?: (nickname: string) => void
  banner?: string
}

export function Auth({ page, account, onLogin, onReset, onNicknameChange, banner }: Props) {
  const recovery = page === 'password'
  const registering = page === 'register'
  const newPassword = recovery || registering
  const { state } = useLocation()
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
  const errorMotion = useRef<Animation | null>(null)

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
          phone: pendingPhone, scene: recovery ? 'reset_password' : registering ? 'register' : 'login',
          captcha_id: challenge.captcha_id, captcha_value: value,
        },
      })
      setSeconds(60)
      setPendingPhone(undefined)
      setNotice({ type: 'info', text: recovery ? '如果这个手机号可以重置密码，你将收到验证码。' : '验证码已发送。' })
      form.getFieldInstance('code')?.focus()
    } catch (error) {
      const fieldError = registering && error instanceof ApiError && error.subCode === 40001
      if (!fieldError) setCaptchaError(errorText(error))
      await loadCaptcha()
      if (fieldError) captchaForm.setFields([{ name: 'value', errors: [errorText(error)] }])
    } finally {
      setSending(false)
    }
  }

  function focusRegistrationError(field: keyof AuthFields) {
    const control = form.getFieldInstance(field)
    control?.focus()
    const input: HTMLInputElement | undefined = control?.input
    errorMotion.current?.cancel()
    if (!input || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const frame = input.closest('.ant-input-password') ?? input
    errorMotion.current = frame.animate(
      [0, -4, 4, -2, 2, 0].map(distance => ({ transform: `translateX(${distance}px)` })),
      { duration: 240, easing: 'ease-out' },
    )
  }

  async function submit(values: AuthFields) {
    if (busy) return
    setBusy(true)
    setNotice(undefined)
    try {
      if (recovery) {
        await api('/auth/password', { method: 'POST', body: { phone: values.phone, code: values.code, new_password: values.password } })
        onReset()
      } else if (registering) {
        const { phone, code, nickname, password } = values
        onLogin(await api<Account>('/auth/register', { method: 'POST', body: { phone, code, nickname, password } }))
      } else {
        const body = mode === 'password' ? { phone: values.phone, password: values.password } : { phone: values.phone, code: values.code }
        onLogin(await api<Account>(mode === 'password' ? '/auth/login/password' : '/auth/login/sms', { method: 'POST', body }))
      }
    } catch (error) {
      const field = registering && error instanceof ApiError
        ? error.subCode === 40002 ? 'code' : error.subCode === 40916 ? 'phone' : undefined
        : undefined
      if (field) {
        form.setFields([{ name: field, errors: [errorText(error)] }])
        focusRegistrationError(field)
      } else {
        setNotice({ type: 'error', text: errorText(error) })
      }
    } finally {
      setBusy(false)
    }
  }

  const isPassword = registering || mode !== 'sms'
  const passwordTitle = account ? account.has_password ? '修改密码' : '设置密码' : '重置密码'
  const title = recovery ? passwordTitle : registering ? '注册微信工作台' : '登录微信工作台'
  const sendButtonText = seconds > 0 ? `${seconds} 秒后重试` : '获取验证码'
  const registerLink = <span>没有账号？ <Link to="/register" state={state}>注册</Link></span>
  return <div className="login-layout">
    <aside className="login-identity"><Brand /><div className="login-statement">
      <h1>管理你的<br />微信公众号和小程序</h1><p>集中查看微信账号、管理团队并发布小程序。</p>
    </div></aside>
    <main className="login-main"><div className={registering ? 'login-form registration-content' : 'login-form'}>
      {recovery && account && onNicknameChange ? <>
        <h2>账号安全</h2>
        <NicknameForm nickname={account.nickname ?? ''} onSaved={onNicknameChange} />
        <h3 className="account-password-title">{title}</h3>
      </> : <h2>{title}</h2>}
      {registering && <p className="registration-intro">验证手机号并设置密码后即可创建账号。</p>}
      {!recovery && !registering && <Tabs activeKey={tab} onChange={key => {
        setTab(key === 'password' ? 'password' : 'sms')
        form.resetFields(['code', 'password'])
        setNotice(undefined)
      }} items={[{ key: 'sms', label: '短信登录' }, { key: 'password', label: '密码登录' }]} />}
      <Form form={form} layout="vertical" requiredMark={false} initialValues={{ phone: recovery ? account?.phone : undefined }} onFinish={submit}
        className={registering ? 'registration-form' : undefined}
        onFinishFailed={registering ? ({ errorFields }) => {
          const field = registrationFieldOrder.find(name => errorFields.some(error => error.name[0] === name))
          if (field) focusRegistrationError(field)
        } : undefined}>
        <div className={registering ? 'registration-fields' : undefined}>
          <Form.Item name="phone" label="手机号" rules={phoneRules}>
            <Input inputMode="tel" autoComplete="tel" maxLength={11} readOnly={Boolean(recovery && account)} placeholder="请输入手机号" />
          </Form.Item>
          {mode !== 'password' && <Form.Item name="code" label="短信验证码" rules={[
            { required: true, message: '请输入短信验证码' },
            ...(registering ? [{ pattern: /^\d{6}$/, message: '请输入 6 位短信验证码' }] : []),
          ]} extra={registering && notice?.type === 'info' ? notice.text : undefined}>
            {registering ? <RegistrationCodeInput inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="输入 6 位验证码"
              action={<Button disabled={seconds > 0} onClick={() => void openCaptcha().catch(() => undefined)}>{sendButtonText}</Button>} /> :
              <Input inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="请输入验证码" suffix={
                <Button type="link" size="small" disabled={seconds > 0} onClick={() => void openCaptcha().catch(() => undefined)}>{sendButtonText}</Button>
              } />}
          </Form.Item>}
        </div>
        {isPassword && <div className={registering ? 'registration-fields registration-profile' : undefined}>
          {registering && <Form.Item name="nickname" label={<>昵称 <span className="registration-optional">选填</span></>} rules={[
            { validator: async (_, value?: string) => {
              if (Array.from(value?.trim() ?? '').length > 40) throw new Error('昵称最多 40 个字符')
            } },
          ]}>
            <Input autoComplete="nickname" placeholder="输入你希望显示的名字" />
          </Form.Item>}
          <Form.Item name="password" label={recovery ? '新密码' : '密码'} rules={[
            { required: true, message: '请输入密码' },
            ...(newPassword ? [{ validator: async (_: unknown, value?: string) => {
              if (!value) return
              const length = new TextEncoder().encode(value).length
              if (length < 6) throw new Error('密码太短，请使用更长的密码')
              if (length > 72) throw new Error('密码过长，请缩短后重试')
            } }] : []),
          ]}>
            <Input.Password visibilityToggle={{ tabIndex: -1 }}
              autoComplete={newPassword ? 'new-password' : 'current-password'} placeholder={registering ? '设置登录密码' : '请输入密码'} />
          </Form.Item>
          {newPassword && <Form.Item name="confirm" label="确认密码" dependencies={['password']} rules={[
            { required: true, message: '请再次输入密码' },
            ({ getFieldValue }) => ({ validator: async (_, value) => {
              const password: string | undefined = getFieldValue('password')
              if (value && password && value !== password) throw new Error('两次输入的密码不一致')
            } }),
          ]}><Input.Password visibilityToggle={{ tabIndex: -1 }}
            autoComplete="new-password" placeholder={registering ? '再次输入密码' : undefined} /></Form.Item>}
        </div>}
        <Button type="primary" htmlType="submit" block loading={busy}>{recovery ? '保存并重新登录' : registering ? '注册并进入工作台' : '登录'}</Button>
      </Form>
      <div className="login-links">{recovery ? <Link to={account ? '/' : '/login'}>{account ? '返回工作台' : '返回登录'}</Link> :
        registering ? <span>已有账号？ <Link to="/login" state={state}>登录</Link></span> :
          tab === 'password' ? <Space><Link to="/password">忘记密码</Link>{registerLink}</Space> : registerLink}</div>
      <div className="login-feedback" aria-live="polite">
        {notice ? (!registering || notice.type === 'error') && <Alert type={notice.type} title={notice.text} showIcon /> :
          banner && <Alert type="info" title={banner} showIcon />}
      </div>
    </div></main>
    <Modal centered title="图形验证码" open={pendingPhone !== undefined} onCancel={() => setPendingPhone(undefined)}
      okText="发送验证码" cancelText="取消" onOk={() => captchaForm.submit()} confirmLoading={sending} okButtonProps={{ disabled: !challenge || challengeLoading }}>
      <Form form={captchaForm} layout="vertical" className={registering ? 'registration-form' : undefined} onFinish={sendCode}>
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

function RegistrationCodeInput({ action, ...props }: ComponentProps<typeof Input> & { action: ReactNode }) {
  return <div className="registration-code-row"><Input {...props} />{action}</div>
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
