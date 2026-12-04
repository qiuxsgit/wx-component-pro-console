import { useState, type ComponentProps, type ReactNode } from 'react'
import { Alert, Button, Form, Input, Space, Tabs } from 'antd'
import { Link, useLocation } from 'react-router-dom'
import { confirmPasswordRules, focusFormError, nicknameRules, passwordLengthRule, phoneRules, smsCodeRules } from '../lib/accountForms'
import { api, ApiError, errorText } from '../lib/api'
import type { Account } from '../lib/model'
import { useSmsChallenge, useSmsCountdown } from '../SmsChallenge'
import { Brand, useBrand } from '../ui'

type Mode = 'sms' | 'password' | 'recover'
interface AuthFields { phone: string; code?: string; nickname?: string; password?: string; confirm?: string }

const registrationFieldOrder = ['phone', 'code', 'nickname', 'password', 'confirm'] as const

interface Props {
  page: 'login' | 'register' | 'password'
  account: Account | null
  onLogin: (account: Account) => void
  onReset: () => void
  banner?: string
}

export function Auth({ page, account, onLogin, onReset, banner }: Props) {
  const { name: brandName } = useBrand()
  const recovery = page === 'password'
  const registering = page === 'register'
  const newPassword = recovery || registering
  const { state } = useLocation()
  const [tab, setTab] = useState<'sms' | 'password'>('sms')
  const mode: Mode = recovery ? 'recover' : tab
  const [form] = Form.useForm<AuthFields>()
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<{ type: 'error' | 'info'; text: string }>()
  const { seconds, start: startCountdown } = useSmsCountdown()
  const challenge = useSmsChallenge(registering)

  async function openCaptcha() {
    const { phone } = await form.validateFields(['phone'])
    challenge.open({
      send: answer => api('/auth/sms-code', { method: 'POST', body: {
        ...answer, phone, scene: recovery ? 'reset_password' : registering ? 'register' : 'login',
      } }),
      onSent: () => {
        startCountdown()
        setNotice({ type: 'info', text: recovery ? '如果这个手机号可以重置密码，你将收到验证码。' : '验证码已发送。' })
        form.getFieldInstance('code')?.focus()
      },
    })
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
        focusFormError(form, [field])
      } else {
        setNotice({ type: 'error', text: errorText(error) })
      }
    } finally {
      setBusy(false)
    }
  }

  const isPassword = registering || mode !== 'sms'
  const passwordTitle = account ? account.has_password ? '修改密码' : '设置密码' : '重置密码'
  const title = recovery ? passwordTitle : `${registering ? '注册' : '登录'}${brandName}`
  const sendButtonText = seconds > 0 ? `${seconds} 秒后重试` : '获取验证码'
  const registerLink = <span>没有账号？ <Link to="/register" state={state}>注册</Link></span>
  return <div className="login-layout">
    <aside className="login-identity"><Brand /><div className="login-statement">
      <h1>管理你的<br />微信公众号和小程序</h1><p>集中查看微信账号、管理团队并发布小程序。</p>
    </div></aside>
    <main className="login-main"><div className={registering ? 'login-form registration-content' : 'login-form'}>
      <h2>{title}</h2>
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
          if (field) focusFormError(form, [field])
        } : undefined}>
        <div className={registering ? 'registration-fields' : undefined}>
          <Form.Item name="phone" label="手机号" rules={phoneRules}>
            <Input inputMode="tel" autoComplete="tel" maxLength={11} readOnly={Boolean(recovery && account)} placeholder="请输入手机号" />
          </Form.Item>
          {mode !== 'password' && <Form.Item name="code" label="短信验证码" rules={registering ? smsCodeRules : smsCodeRules.slice(0, 1)} extra={registering && notice?.type === 'info' ? notice.text : undefined}>
            {registering ? <RegistrationCodeInput inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="输入 6 位验证码"
              action={<Button disabled={seconds > 0} onClick={() => void openCaptcha().catch(() => undefined)}>{sendButtonText}</Button>} /> :
              <Input inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="请输入验证码" suffix={
                <Button type="link" size="small" disabled={seconds > 0} onClick={() => void openCaptcha().catch(() => undefined)}>{sendButtonText}</Button>
              } />}
          </Form.Item>}
        </div>
        {isPassword && <div className={registering ? 'registration-fields registration-profile' : undefined}>
          {registering && <Form.Item name="nickname" label={<>昵称 <span className="registration-optional">选填</span></>} rules={nicknameRules}>
            <Input autoComplete="nickname" placeholder="输入你希望显示的名字" />
          </Form.Item>}
          <Form.Item name="password" label={recovery ? '新密码' : '密码'} rules={[
            { required: true, message: '请输入密码' },
            ...(newPassword ? [passwordLengthRule] : []),
          ]}>
            <Input.Password visibilityToggle={{ tabIndex: -1 }}
              autoComplete={newPassword ? 'new-password' : 'current-password'} placeholder={registering ? '设置登录密码' : '请输入密码'} />
          </Form.Item>
          {newPassword && <Form.Item name="confirm" label="确认密码" dependencies={['password']} rules={confirmPasswordRules}><Input.Password visibilityToggle={{ tabIndex: -1 }}
            autoComplete="new-password" placeholder={registering ? '再次输入密码' : undefined} /></Form.Item>}
        </div>}
        <Button type="primary" htmlType="submit" block loading={busy}>{recovery ? '保存并重新登录' : registering ? '注册并进入工作台' : '登录'}</Button>
      </Form>
      <div className="login-links">{recovery ? <Link to={account ? '/' : '/login'} state={state}>{account ? '返回工作台' : '返回登录'}</Link> :
        registering ? <span>已有账号？ <Link to="/login" state={state}>登录</Link></span> :
          tab === 'password' ? <Space><Link to="/password" state={state}>忘记密码</Link>{registerLink}</Space> : registerLink}</div>
      <div className="login-feedback" aria-live="polite">
        {notice ? (!registering || notice.type === 'error') && <Alert type={notice.type} title={notice.text} showIcon /> :
          banner && <Alert type="info" title={banner} showIcon />}
      </div>
    </div></main>
    {challenge.dialog}
  </div>
}

function RegistrationCodeInput({ action, ...props }: ComponentProps<typeof Input> & { action: ReactNode }) {
  return <div className="registration-code-row"><Input {...props} />{action}</div>
}
