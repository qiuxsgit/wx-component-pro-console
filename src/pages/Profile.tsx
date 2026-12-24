import { Alert, Button, Form, Input, Modal, Space, Tabs } from 'antd'
import { useRef, useState, type ComponentProps, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { confirmPasswordRules, focusFormError, nicknameRules, passwordLengthRule, phoneRules, smsCodeRules } from '../lib/accountForms'
import { api, ApiError, errorText } from '../lib/api'
import { PageHeading } from '../ui'
import { MCPConfirmation } from './projects/Confirmation'
import { Tokens } from './projects/Tokens'
import type { Account, WeChatAccount, WorkspaceDetail } from '../lib/model'
import { useSmsChallenge, useSmsCountdown } from '../SmsChallenge'

type Action = 'nickname' | 'password' | 'phone'
type Feedback = { type: 'info' | 'error' | 'success'; title: string }

interface Props {
  account: Account
  onNicknameChange: (value: string) => void
  onReauthenticate: (message: string) => void
}

export function PersonalSettings({ workspace, accounts, ...props }: Props & { workspace: WorkspaceDetail; accounts?: WeChatAccount[] }) {
  const [search, setSearch] = useSearchParams()
  const ticket = search.get('mcp_confirm')
  const tokens = search.get('tab') === 'tokens'
  return <><PageHeading title="个人设置" /><Tabs destroyOnHidden activeKey={tokens ? 'tokens' : 'profile'}
    onChange={tab => setSearch(tab === 'tokens' ? { tab } : {}, { replace: true })} items={[
    { key: 'profile', label: '账号与安全', children: <Profile {...props} /> },
    { key: 'tokens', label: 'MCP 令牌', children: <Tokens tid={workspace.tenant_id} accounts={accounts}
      canRead={workspace.role === 'owner' || workspace.permissions.includes('project.read')} /> },
  ]} />
    {tokens && search.size === 2 && ticket && /^[A-Za-z0-9_-]{26}$/.test(ticket) &&
      <MCPConfirmation key={ticket} workspace={workspace} ticket={ticket} accounts={accounts ?? []}
        onClose={() => setSearch({ tab: 'tokens' }, { replace: true })} />}
  </>
}

export function Profile({ account, onNicknameChange, onReauthenticate }: Props) {
  const [action, setAction] = useState<Action>()
  const [feedback, setFeedback] = useState<Feedback>()
  const actionButton = useRef<HTMLElement>(null)
  const passwordAction = account.has_password ? '修改密码' : '设置密码'
  const maskedPhone = `${account.phone.slice(0, 3)}****${account.phone.slice(-4)}`

  function openAction(next: Action, button: HTMLElement) {
    actionButton.current = button
    setFeedback(undefined)
    setAction(next)
  }

  function closeAction() {
    const button = actionButton.current
    setAction(undefined)
    requestAnimationFrame(() => button?.focus())
  }

  return <div className="profile-page" role="region" aria-label="账号与安全">
    <div className="panel profile-panel">
      <section className="profile-group" aria-labelledby="profile-personal">
        <h2 id="profile-personal">个人信息</h2>
        <div className="profile-row"><span>昵称</span><span className="profile-value">{account.nickname || '未设置'}</span>
          <Button onClick={event => openAction('nickname', event.currentTarget)}>编辑昵称</Button></div>
      </section>
      <section className="profile-group" aria-labelledby="profile-account">
        <h2 id="profile-account">账号信息</h2>
        <div className="profile-row"><span>手机号</span><span className="profile-phone">{account.phone}</span></div>
      </section>
      <section className="profile-group" aria-labelledby="profile-security">
        <h2 id="profile-security">安全</h2>
        <div>
          <div className="profile-row"><span>登录密码</span><span className="subtle">{account.has_password ? '已设置' : '未设置'}</span>
            <Button danger onClick={event => openAction('password', event.currentTarget)}>{passwordAction}</Button></div>
          <div className="profile-row"><span>登录手机号</span><span className="subtle profile-phone">{maskedPhone}</span>
            <Button danger onClick={event => openAction('phone', event.currentTarget)}>变更手机号</Button></div>
        </div>
      </section>
    </div>
    <div aria-live="polite">{feedback && <Alert {...feedback} showIcon />}</div>
    {action === 'nickname' && <NicknameDialog nickname={account.nickname ?? ''} onClose={closeAction} onSaved={nickname => {
      onNicknameChange(nickname)
      closeAction()
      setFeedback({ type: 'success', title: nickname ? '昵称已保存。' : '昵称已清除。' })
    }} />}
    {(action === 'password' || action === 'phone') && <SecurityDialog key={action} action={action} account={account}
      maskedPhone={maskedPhone} passwordAction={passwordAction} onClose={closeAction} onSaved={onReauthenticate} />}
  </div>
}

function NicknameDialog({ nickname, onClose, onSaved }: { nickname: string; onClose: () => void; onSaved: (nickname: string) => void }) {
  const [form] = Form.useForm<{ nickname?: string }>()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function save(values: { nickname?: string }) {
    if (saving) return
    setSaving(true)
    setError('')
    try {
      const result = await api<{ nickname: string }>('/auth/nickname', { method: 'PUT', body: { nickname: values.nickname ?? '' } })
      onSaved(result.nickname)
    } catch (error) {
      setError(errorText(error))
    } finally {
      setSaving(false)
    }
  }

  return <Modal open centered title="编辑昵称" okText="保存昵称" cancelText="取消" confirmLoading={saving}
    onCancel={() => { if (!saving) onClose() }} onOk={() => form.submit()}>
    <Form form={form} layout="vertical" disabled={saving} initialValues={{ nickname }} onFinish={save}
      onFinishFailed={({ errorFields }) => focusFormError(form, errorFields[0].name)}>
      <Form.Item name="nickname" label="昵称" rules={nicknameRules} extra="最多 40 个字符，留空可清除。">
        <Input autoComplete="nickname" placeholder="输入昵称" />
      </Form.Item>
      <div className="profile-feedback" aria-live="polite">{error && <Alert type="error" title={error} showIcon />}</div>
    </Form>
  </Modal>
}

interface SecurityFields { code: string; newPhone?: string; password?: string; confirm?: string }

function SecurityDialog({ action, account, maskedPhone, passwordAction, onClose, onSaved }: {
  action: 'password' | 'phone'; account: Account; maskedPhone: string; passwordAction: string
  onClose: () => void; onSaved: (message: string) => void
}) {
  const [form] = Form.useForm<SecurityFields>()
  const [newStep, setNewStep] = useState(false)
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState<Feedback>()
  const challenge = useSmsChallenge()
  const countdown = useSmsCountdown()
  const changingPassword = action === 'password'
  const confirming = changingPassword || newStep
  const title = changingPassword ? passwordAction : newStep ? '验证新手机号' : '验证当前手机号'

  function resetPhoneStep() {
    form.resetFields()
    setNewStep(false)
    countdown.reset()
  }

  function restartIfExpired(error: unknown) {
    if (!(error instanceof ApiError) || error.subCode !== 40009) return false
    resetPhoneStep()
    setFeedback({ type: 'error', title: errorText(error) })
    return true
  }

  async function requestCode() {
    const newPhone = newStep ? (await form.validateFields(['newPhone'])).newPhone : undefined
    setFeedback(undefined)
    challenge.open({
      send: answer => changingPassword
        ? api('/auth/sms-code', { method: 'POST', body: { ...answer, phone: account.phone, scene: 'reset_password' } })
        : api('/auth/phone/sms-code', { method: 'POST', body: { ...answer, new_phone: newPhone } }),
      onSent: () => {
        countdown.start()
        form.setFieldValue('code', '')
        setFeedback({ type: 'info', title: '验证码已发送。' })
        form.getFieldInstance('code')?.focus()
      },
      onError: restartIfExpired,
    })
  }

  async function save({ code, newPhone, password }: SecurityFields) {
    if (busy) return
    setBusy(true)
    setFeedback(undefined)
    try {
      if (changingPassword) {
        await api('/auth/password', { method: 'POST', body: { phone: account.phone, code, new_password: password } })
        onSaved('密码已保存，请重新登录。')
      } else if (newStep) {
        await api('/auth/phone', { method: 'PUT', body: { new_phone: newPhone, code } })
        onSaved('手机号已变更，请使用新手机号重新登录。')
      } else {
        await api('/auth/phone/verify', { method: 'POST', body: { code } })
        form.resetFields()
        countdown.reset()
        setNewStep(true)
      }
    } catch (error) {
      if (restartIfExpired(error)) return
      if (error instanceof ApiError && (error.subCode === 40002 || error.subCode === 40916)) {
        const field = error.subCode === 40916 ? 'newPhone' : 'code'
        form.setFields([{ name: field, errors: [errorText(error)] }])
        requestAnimationFrame(() => focusFormError(form, [field]))
      } else {
        setFeedback({ type: 'error', title: errorText(error) })
      }
    } finally {
      setBusy(false)
    }
  }

  return <>
    <Modal open centered title={title} okText={changingPassword ? '保存密码' : newStep ? '确认变更' : '下一步'}
      cancelText="取消" okButtonProps={{ danger: confirming }} confirmLoading={busy}
      closable={{ disabled: busy }} keyboard={!busy && !challenge.pending} mask={{ closable: false }}
      footer={newStep ? (_, { OkBtn }) => <Space>
        <Button disabled={busy} onClick={() => { resetPhoneStep(); setFeedback(undefined) }}>上一步</Button><OkBtn />
      </Space> : undefined}
      onCancel={() => { if (!busy && !challenge.pending) onClose() }} onOk={() => form.submit()}>
      <Form form={form} layout="vertical" requiredMark={false} disabled={busy} onFinish={save}
        onFinishFailed={({ errorFields }) => focusFormError(form, errorFields[0].name)}>
        <p className="subtle profile-dialog-intro">{changingPassword ? '验证当前手机号后保存密码，保存后需重新登录。' :
          newStep ? '变更后使用新手机号登录，所有设备需重新登录。' : '先验证当前手机号，再验证新手机号。'}</p>
        {newStep ? <Form.Item name="newPhone" label="新手机号" rules={[...phoneRules, { validator: async (_, value?: string) => {
          if (value === account.phone) throw new Error('请输入与当前手机号不同的号码')
        } }]}>
          <Input autoComplete="tel" inputMode="tel" maxLength={11} placeholder="输入新手机号"
            onChange={() => { countdown.reset(); form.setFieldValue('code', ''); setFeedback(undefined) }} />
        </Form.Item> : <Form.Item label="当前手机号" htmlFor="profile-current-phone">
          <Input id="profile-current-phone" value={maskedPhone} readOnly />
        </Form.Item>}
        <Form.Item name="code" label="短信验证码" rules={smsCodeRules}>
          <CodeInput inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="输入 6 位验证码"
            action={<Button disabled={countdown.seconds > 0} onClick={() => void requestCode().catch(() => focusFormError(form, ['newPhone']))}>
              {countdown.seconds > 0 ? `${countdown.seconds} 秒后重试` : '获取验证码'}</Button>} />
        </Form.Item>
        {changingPassword && <>
          <Form.Item name="password" label="新密码" rules={[{ required: true, message: '请输入新密码' }, passwordLengthRule]}>
            <Input.Password autoComplete="new-password" />
          </Form.Item>
          <Form.Item name="confirm" label="确认新密码" dependencies={['password']} rules={confirmPasswordRules}>
            <Input.Password autoComplete="new-password" />
          </Form.Item>
        </>}
        <div className="profile-feedback" aria-live="polite">{feedback && <Alert {...feedback} showIcon />}</div>
      </Form>
    </Modal>
    {challenge.dialog}
  </>
}

function CodeInput({ action, ...props }: ComponentProps<typeof Input> & { action: ReactNode }) {
  return <div className="profile-code-row"><Input {...props} />{action}</div>
}
