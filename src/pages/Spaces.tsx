import { useState } from 'react'
import { Alert, Button, Empty, Form, Input, List, Modal, Space, Tag } from 'antd'
import { Link, useNavigate } from 'react-router-dom'
import { api, errorText } from '../lib/api'
import { roleLabels, type Invitation, type Workspace, workspaceHome } from '../lib/model'
import { useRequest } from '../lib/useRequest'
import { Brand, Loading, PageHeading, RequestError } from '../ui'

export function CreateWorkspace({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (space: Workspace) => void }) {
  const [form] = Form.useForm<{ name: string }>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function create({ name }: { name: string }) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const space = await api<Workspace>('/tenants', { method: 'POST', body: { name: name.trim() } })
      form.resetFields()
      onCreated(space)
    } catch (cause) {
      setError(errorText(cause))
    } finally { setBusy(false) }
  }

  return <Modal centered title="创建工作空间" open={open} okText="创建工作空间" cancelText="取消"
    confirmLoading={busy} onOk={() => form.submit()} onCancel={() => { if (!busy) { setError(''); form.resetFields(); onClose() } }}>
    <p>创建后，你可以添加微信账号并邀请团队成员。</p>
    <Form form={form} layout="vertical" onFinish={create}>
      <Form.Item name="name" label="工作空间名称" rules={[{ required: true, whitespace: true, max: 64 }]}><Input maxLength={64} /></Form.Item>
    </Form>
    {error && <Alert type="error" title={error} showIcon />}
  </Modal>
}

interface SpaceSelectionProps {
  spaces: Workspace[]
  onOpen: (workspace: Workspace) => void
  onCreate: () => void
  onLogout: () => void
}

export function SpaceSelection({ spaces, onOpen, onCreate, onLogout }: SpaceSelectionProps) {
  const [invitations] = useRequest<Invitation[]>('/invitations')
  const hasInvite = invitations.status === 'success' && invitations.data.length > 0
  const available = spaces.some(space => space.status === 1)
  return <div className="entry-layout"><header className="top-bar"><Brand /><Button type="link" onClick={onLogout}>退出登录</Button></header>
    <main className="entry-main"><PageHeading title={available ? '选择工作空间' : '开始使用微信工作台'} action={
      <Button type={hasInvite && !available ? 'default' : 'primary'} onClick={onCreate}>创建工作空间</Button>
    } />
      {hasInvite && <Alert type="info" title={`你有 ${invitations.data.length} 个邀请`} showIcon action={<Link to="/invitations">查看邀请</Link>} />}
      <section className="panel">
        {spaces.length > 0 ? <List dataSource={spaces} renderItem={space => <List.Item actions={[
          space.status === 1 ? <Button key="open" onClick={() => onOpen(space)}>进入工作空间</Button>
            : <Space key="disabled"><Tag>已停用</Tag>请联系平台</Space>,
        ]}><List.Item.Meta title={space.name} description={roleLabels[space.role]} /></List.Item>} /> :
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="创建工作空间管理微信账号，或接受邀请加入已有工作空间。" />}
      </section>
    </main></div>
}

export function Invitations({ onAccepted, onLogout }: { onAccepted: (id: string) => void; onLogout: () => void }) {
  const [invitations, retry] = useRequest<Invitation[]>('/invitations')
  const [pending, setPending] = useState<string>()
  const [error, setError] = useState('')
  const navigate = useNavigate()

  async function respond(invitation: Invitation, action: 'accept' | 'decline') {
    if (pending) return
    setError('')
    setPending(invitation.id)
    try {
      await api(`/invitations/${encodeURIComponent(invitation.id)}/${action}`, { method: 'POST' })
      if (action === 'accept') onAccepted(invitation.tenant_id)
      else retry()
    } catch (cause) {
      setError(errorText(cause))
      retry()
    } finally { setPending(undefined) }
  }

  return <div className="entry-layout"><header className="top-bar"><Brand /><Button type="link" onClick={onLogout}>退出登录</Button></header>
    <main className="entry-main"><PageHeading title="待处理邀请" action={<Button onClick={() => void navigate('/tenants')}>返回工作空间</Button>} />
      {error && <Alert type="error" title={error} showIcon />}
      <section className="panel">
        {invitations.status === 'loading' && <Loading />}
        {invitations.status === 'error' && <RequestError error={invitations.error} retry={retry} />}
        {invitations.status === 'success' && <List dataSource={invitations.data} locale={{ emptyText: '暂无待处理邀请' }} renderItem={invitation => <List.Item actions={[
          <Button key="decline" disabled={Boolean(pending)} onClick={() => void respond(invitation, 'decline')}>拒绝</Button>,
          <Button key="accept" type="primary" loading={pending === invitation.id} disabled={Boolean(pending) && pending !== invitation.id}
            onClick={() => void respond(invitation, 'accept')}>接受并进入</Button>,
        ]}><List.Item.Meta title={invitation.tenant_name} description={`${roleLabels[invitation.role]} · 有效至 ${new Date(invitation.expires_at).toLocaleString('zh-CN')}`} /></List.Item>} />}
      </section>
    </main></div>
}

export function firstWorkspace(spaces: Workspace[], recent: string | null): string | undefined {
  const available = spaces.filter(space => space.status === 1)
  const preferred = available.find(space => space.tenant_id === recent)
  const workspace = preferred ?? (available.length === 1 ? available[0] : undefined)
  return workspace && workspaceHome(workspace.tenant_id)
}
