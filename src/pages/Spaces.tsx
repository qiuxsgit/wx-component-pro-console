import { AppstoreAddOutlined, MailOutlined, UserOutlined } from '@ant-design/icons'
import { useEffect, useRef, useState } from 'react'
import { Alert, Button, Form, Input, List, Modal, Space, Tag } from 'antd'
import { Link, useNavigate } from 'react-router-dom'
import { ApiError, api, errorText } from '../lib/api'
import { roleLabels, type Account, type Invitation, type Workspace, workspaceHome } from '../lib/model'
import { useRequest } from '../lib/useRequest'
import { Brand, Loading, PageHeading, RequestError } from '../ui'

type CreationFields = { identifier?: string; name: string; remark?: string }
type Created = (workspace: Workspace) => void

function WorkspaceCreationForm({ inline, onBack, onCreated, onBusy }: {
  inline?: boolean; onBack: () => void; onCreated: Created; onBusy?: (busy: boolean) => void
}) {
  const [form] = Form.useForm<CreationFields>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const motion = useRef<Animation | undefined>(undefined)

  function focusInvalid(field: keyof CreationFields) {
    const control = form.getFieldInstance(field) as { focus: () => void; nativeElement?: HTMLElement } | undefined
    control?.focus()
    motion.current?.cancel()
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      motion.current = control?.nativeElement?.animate([
        { transform: 'translateX(0)' }, { transform: 'translateX(-4px)' },
        { transform: 'translateX(4px)' }, { transform: 'translateX(-2px)' },
        { transform: 'translateX(2px)' }, { transform: 'translateX(0)' },
      ], { duration: 240, easing: 'ease-out' })
    }
  }

  async function create({ identifier, name, remark }: CreationFields) {
    if (busy) return
    setBusy(true)
    onBusy?.(true)
    setError('')
    try {
      onCreated(await api<Workspace>('/tenants', {
        method: 'POST',
        body: { identifier: identifier?.trim(), name: name.trim(), remark: remark?.trim() },
      }))
    } catch (cause) {
      const code = cause instanceof ApiError ? cause.subCode : undefined
      const field = code === 40007 || code === 40917 ? 'identifier' : code === 40008 ? 'remark' : undefined
      if (field) {
        form.setFields([{ name: field, errors: [errorText(cause)] }])
        focusInvalid(field)
      } else {
        setError(code === 40901 ? '已达到创建上限。你仍可接受邀请加入已有工作空间。' : errorText(cause))
      }
    } finally {
      setBusy(false)
      onBusy?.(false)
    }
  }

  return <Form form={form} name={inline ? 'first-workspace' : 'create-workspace'} layout="vertical" className="workspace-form"
    requiredMark={false} onFinish={create} onFinishFailed={({ errorFields }) => {
      const field = errorFields[0]?.name[0]
      if (field) focusInvalid(field as keyof CreationFields)
    }}>
    <Form.Item name="identifier" label="工作空间标识（选填）" extra={
      <><strong>创建后不可修改。</strong><br />限 64 个英文字母、数字、短横线（-）或下划线（_）。</>
    } rules={[{ transform: (value?: string) => value?.trim(), pattern: /^[A-Za-z0-9_-]{0,64}$/, message: '请输入有效的工作空间标识。' }]}>
      <Input autoFocus={inline} autoComplete="off" spellCheck={false} readOnly={busy} placeholder="留空时自动生成" />
    </Form.Item>
    <Form.Item name="name" label="工作空间名称" rules={[
      { transform: (value?: string) => value?.trim(), required: true, max: 64, message: '请输入 1 至 64 个字符。' },
    ]}>
      <Input readOnly={busy} placeholder="例如：华翠网络" />
    </Form.Item>
    <Form.Item name="remark" label="备注（选填）" rules={[
      { transform: (value?: string) => value?.trim(), max: 500, message: '备注最多 500 个字符。' },
    ]}>
      <Input.TextArea rows={2} readOnly={busy} placeholder="例如：管理品牌公众号和活动小程序" />
    </Form.Item>
    {error && <Alert type="error" title={error} showIcon />}
    <Space className="workspace-form-actions">
      <Button type={inline ? 'text' : 'default'} onClick={onBack} disabled={busy}>{inline ? '返回' : '取消'}</Button>
      <Button type="primary" htmlType="submit" loading={busy}>创建工作空间</Button>
    </Space>
  </Form>
}

export function CreateWorkspace({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: Created }) {
  const [busy, setBusy] = useState(false)
  return <Modal centered title="创建工作空间" open={open} destroyOnHidden footer={null} onCancel={() => { if (!busy) onClose() }}>
    <WorkspaceCreationForm onBack={onClose} onCreated={onCreated} onBusy={setBusy} />
  </Modal>
}

function EntryHeader({ account, onLogout }: { account: Account; onLogout: () => void }) {
  const phone = `${account.phone.slice(0, 3)}****${account.phone.slice(-4)}`
  return <header className="top-bar"><Brand />
    <div className="entry-account-actions">
      <div className="entry-account" role="group" aria-label="当前登录账号">
        <span className="entry-account-icon"><UserOutlined aria-hidden /></span>
        {account.nickname && <strong title={account.nickname}>{account.nickname}</strong>}
        <span className="entry-account-phone">{phone}</span>
      </div>
      <Button type="link" onClick={onLogout}>退出登录</Button>
    </div>
  </header>
}

function SpaceList({ spaces, onOpen }: { spaces: Workspace[]; onOpen: (workspace: Workspace) => void }) {
  return <section className="panel">
    <List dataSource={spaces} renderItem={space => <List.Item actions={[
      space.status === 1 ? <Button key="open" onClick={() => onOpen(space)}>进入工作空间</Button>
        : <Space key="disabled"><Tag>已停用</Tag>请联系平台</Space>,
    ]}><List.Item.Meta title={space.name} description={roleLabels[space.role]} /></List.Item>} />
  </section>
}

interface SpaceSelectionProps {
  account: Account
  spaces: Workspace[]
  onOpen: (workspace: Workspace) => void
  onCreate: () => void
  onCreated: Created
  onAccepted: (id: string) => void
  onLogout: () => void
}

export function SpaceSelection({ account, spaces, onOpen, onCreate, onCreated, onAccepted, onLogout }: SpaceSelectionProps) {
  const [invitations, retry] = useRequest<Invitation[]>('/invitations')
  const [step, setStep] = useState<'choose' | 'create' | 'invite'>('choose')
  const returnFocus = useRef<'create' | 'invite' | null>(null)
  const invitedHeading = useRef<HTMLHeadingElement>(null)
  const createButton = useRef<HTMLButtonElement>(null)
  const inviteButton = useRef<HTMLButtonElement>(null)
  const inviteCount = invitations.status === 'success' ? invitations.data.length : 0
  const available = spaces.some(space => space.status === 1)

  useEffect(() => {
    if (step === 'invite') invitedHeading.current?.focus()
    if (step === 'choose' && returnFocus.current) {
      const button = returnFocus.current === 'create' ? createButton : inviteButton
      button.current?.focus()
      returnFocus.current = null
    }
  }, [step])

  function back() {
    if (step !== 'choose') returnFocus.current = step
    setStep('choose')
  }

  return <div className="entry-layout"><EntryHeader account={account} onLogout={onLogout} />
    {available ? <main className="entry-main">
      <PageHeading title="选择工作空间" action={<Button type="primary" onClick={onCreate}>创建工作空间</Button>} />
      {inviteCount > 0 && <Alert type="info" title={`你有 ${inviteCount} 个邀请`} showIcon action={<Link to="/invitations">查看邀请</Link>} />}
      <SpaceList spaces={spaces} onOpen={onOpen} />
    </main> : <main className="entry-main onboarding">
      {step === 'choose' && <>
        <PageHeading title="暂无可用的工作空间" subtitle="请先创建或加入一个工作空间。" />
        <div className="panel onboarding-choices">
          <section className="onboarding-choice">
            <span className="onboarding-icon"><AppstoreAddOutlined aria-hidden /></span>
            <h2>创建工作空间</h2>
            <p>添加微信账号，邀请团队成员。</p>
            <div className="onboarding-choice-actions">
              <Button ref={createButton} variant="filled" color="primary" onClick={() => setStep('create')}>创建工作空间</Button>
            </div>
          </section>
          <section className="onboarding-choice">
            <span className="onboarding-icon"><MailOutlined aria-hidden /></span>
            <h2>加入已有工作空间</h2>
            <p>接受团队通过手机号发来的邀请。</p>
            <div className="onboarding-choice-actions">
              <Button ref={inviteButton} variant="filled" color="primary" onClick={() => { retry(); setStep('invite') }}>查看邀请</Button>
              {inviteCount > 0 && <span>{inviteCount} 个待处理</span>}
            </div>
          </section>
        </div>
        {spaces.length > 0 && <SpaceList spaces={spaces} onOpen={onOpen} />}
      </>}
      {step === 'create' && <div className="onboarding-create">
        <PageHeading title="创建工作空间" subtitle="创建后即可添加微信账号、邀请团队成员。" />
        <section className="panel">
          <WorkspaceCreationForm inline onBack={back} onCreated={onCreated} />
        </section>
      </div>}
      {step === 'invite' && <>
        <div className="page-heading"><div>
          <h1 ref={invitedHeading} tabIndex={-1}>查看邀请</h1>
          <div className="subtle">核对工作空间和角色，接受后即可进入。</div>
        </div></div>
        <InvitationPanel invitations={invitations} retry={retry} onAccepted={onAccepted} onBack={back} />
      </>}
    </main>}
  </div>
}

type InvitationResult = ReturnType<typeof useRequest<Invitation[]>>[0]

function InvitationPanel({ invitations, retry, onAccepted, onBack }: {
  invitations: InvitationResult; retry: () => void; onAccepted: (id: string) => void; onBack?: () => void
}) {
  const [pending, setPending] = useState<string>()
  const [error, setError] = useState('')
  const panel = useRef<HTMLElement>(null)
  const empty = invitations.status === 'success' && invitations.data.length === 0

  function refresh() {
    panel.current?.focus()
    retry()
  }

  async function respond(invitation: Invitation, action: 'accept' | 'decline') {
    if (pending) return
    setError('')
    setPending(invitation.id)
    try {
      await api(`/invitations/${encodeURIComponent(invitation.id)}/${action}`, { method: 'POST' })
      if (action === 'accept') onAccepted(invitation.tenant_id)
      else refresh()
    } catch (cause) {
      setError(errorText(cause))
      refresh()
    } finally {
      setPending(undefined)
    }
  }

  return <section ref={panel} tabIndex={-1} className="panel invitation-panel" aria-label="待处理邀请">
    {error && <Alert type="error" title={error} showIcon />}
    {invitations.status === 'loading' && <Loading />}
    {invitations.status === 'error' && <RequestError error={invitations.error} retry={refresh} />}
    {empty && <div className="invitation-empty">
      <h2>暂无待处理邀请</h2>
      <p>请团队管理员用你当前登录的手机号发送邀请。</p>
    </div>}
    {invitations.status === 'success' && !empty && <List dataSource={invitations.data} renderItem={invitation => <List.Item actions={[
      <Button key="decline" disabled={Boolean(pending)} onClick={() => void respond(invitation, 'decline')}>拒绝</Button>,
      <Button key="accept" type="primary" loading={pending === invitation.id} disabled={Boolean(pending) && pending !== invitation.id}
        onClick={() => void respond(invitation, 'accept')}>接受并进入</Button>,
    ]}><List.Item.Meta title={invitation.tenant_name} description={`加入角色：${roleLabels[invitation.role]} · 有效至 ${new Date(invitation.expires_at).toLocaleString('zh-CN')}`} /></List.Item>} />}
    {(onBack || empty) && <Space className="workspace-form-actions">
      {onBack && <Button type="text" onClick={onBack} disabled={Boolean(pending)}>返回</Button>}
      {empty && <Button onClick={refresh}>刷新邀请</Button>}
    </Space>}
  </section>
}

export function Invitations({ account, onAccepted, onLogout }: { account: Account; onAccepted: (id: string) => void; onLogout: () => void }) {
  const [invitations, retry] = useRequest<Invitation[]>('/invitations')
  const navigate = useNavigate()
  return <div className="entry-layout"><EntryHeader account={account} onLogout={onLogout} />
    <main className="entry-main">
      <PageHeading title="待处理邀请" action={<Button onClick={() => void navigate('/tenants')}>返回工作空间</Button>} />
      <InvitationPanel invitations={invitations} retry={retry} onAccepted={onAccepted} />
    </main>
  </div>
}

export function firstWorkspace(spaces: Workspace[], recent: string | null): string | undefined {
  const available = spaces.filter(space => space.status === 1)
  const preferred = available.find(space => space.tenant_id === recent)
  const workspace = preferred ?? (available.length === 1 ? available[0] : undefined)
  return workspace && workspaceHome(workspace.tenant_id)
}
