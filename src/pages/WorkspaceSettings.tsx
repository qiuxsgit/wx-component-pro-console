import { useState } from 'react'
import { Alert, Button, Form, Input, Modal, Select, Typography } from 'antd'
import { ApiError, api, errorText } from '../lib/api'
import { roleLabels, workspacePath, type WorkspaceDetail, type Role } from '../lib/model'
import { PageHeading } from '../ui'
import { useRequest } from '../lib/useRequest'

type Action = 'rename' | 'transfer' | 'leave' | 'delete'
const labels = { rename: '修改名称', transfer: '转让所有权', leave: '退出工作空间', delete: '删除工作空间' }
interface Props { workspace: WorkspaceDetail; onChanged: () => void; onExit: () => void }
type Member = { account_id: string; phone: string; role: Role }

function SettingsDialog({ action, workspace, close, done }: { action: Action; workspace: WorkspaceDetail; close: () => void; done: () => void }) {
  const path = workspacePath(workspace.tenant_id)
  const [members, retry] = useRequest<Member[]>(action === 'transfer' ? `${path}/members` : null)
  const [value, setValue] = useState(action === 'rename' ? workspace.name : '')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const choices = members.status === 'success' ? members.data.filter(member => member.role !== 'owner') : []
  const valid = action === 'delete' ? value === workspace.name : action === 'rename' ? Boolean(value.trim()) && [...value.trim()].length <= 64 && value.trim() !== workspace.name : action === 'leave' || choices.some(member => member.account_id === value)

  async function save() {
    if (!valid || busy) return
    setBusy(true)
    setError('')
    try {
      if (action === 'rename') await api(path, { method: 'PATCH', body: { name: value.trim() } })
      if (action === 'transfer') await api(`${path}/transfer`, { method: 'POST', body: { account_id: value } })
      if (action === 'leave') await api(`${path}/leave`, { method: 'POST' })
      if (action === 'delete') await api(path, { method: 'DELETE' })
      done()
    } catch (cause) {
      setError(cause instanceof ApiError && cause.subCode === 40902 ? '请先在微信账号页移除这个工作空间里的所有微信账号，再删除工作空间。' : errorText(cause))
    } finally { setBusy(false) }
  }
  return <Modal open centered title={labels[action]} okText={labels[action]} cancelText="取消" onOk={save} onCancel={() => !busy && close()}
    confirmLoading={busy} okButtonProps={{ disabled: !valid, danger: action !== 'rename' }}>
    <Form layout="vertical" onFinish={save}>
      {action === 'rename' && <Form.Item label="工作空间名称" htmlFor="workspace-name" extra="请输入 1 至 64 个字符。"><Input id="workspace-name" value={value} onChange={e => setValue(e.target.value)} /></Form.Item>}
      {action === 'transfer' && <>
        <p>新所有者将获得完整权限，可以删除这个工作空间。转让后，你将成为管理员。</p>
        {members.status === 'error' ? <Alert type="error" title={errorText(members.error)} action={<Button onClick={retry}>重试</Button>} /> :
          <Form.Item label="新所有者" htmlFor="next-owner"><Select id="next-owner" value={value || undefined} loading={members.status === 'loading'} placeholder="选择一位成员" onChange={setValue}
            notFoundContent="请先邀请其他成员加入工作空间" options={choices.map(m => ({ value: m.account_id, label: m.phone + ' · ' + roleLabels[m.role] }))} /></Form.Item>}
      </>}
      {action === 'delete' && <><p>删除后，所有成员都无法再访问「{workspace.name}」。此操作无法撤销。</p>
        <Form.Item label="输入当前工作空间名称以确认" htmlFor="delete-name"><Input id="delete-name" autoComplete="off" value={value} onChange={e => setValue(e.target.value)} /></Form.Item></>}
      {action === 'leave' && <p>退出「{workspace.name}」后，你将无法访问其中的微信账号，需要收到新邀请才能再次加入。</p>}
      <div aria-live="polite" style={{ minHeight: 24 }}>{error && <Typography.Text type="danger">{error}</Typography.Text>}</div>
    </Form>
  </Modal>
}

export function WorkspaceSettings({ workspace, onChanged, onExit }: Props) {
  const [action, setAction] = useState<Action>()
  const [notice, setNotice] = useState('')
  const owner = workspace.role === 'owner'
  const manage: Action[] = owner ? ['transfer', 'delete'] : ['leave']
  return <>
    <PageHeading title="工作空间设置" />
    <h2 className="settings-heading">基本资料</h2>
    <section className="settings-panel panel">
      <div className="settings-row"><span>工作空间名称</span><strong>{workspace.name}</strong>
        {(owner || workspace.permissions.includes('tenant.update')) && <Button onClick={() => setAction('rename')}>修改名称</Button>}
      </div>
      {workspace.identifier && <div className="settings-row"><span>工作空间标识</span><Typography.Text copyable>{workspace.identifier}</Typography.Text></div>}
      {workspace.remark && <div className="settings-row"><span>备注</span><span className="workspace-remark">{workspace.remark}</span></div>}
      <div className="settings-row"><span>我的角色</span><span>{roleLabels[workspace.role]}</span></div>
      <div className="settings-row"><span>状态</span><span>{workspace.status === 1 ? '已启用' : '已停用'}</span></div>
    </section>
    <h2 className="settings-heading">工作空间管理</h2>
    <section className="settings-panel panel">{manage.map(kind => <div key={kind} className="settings-row">
      <span>{labels[kind]}</span>
      <Typography.Text type="secondary">{kind === 'transfer' ? '转让后，你将成为管理员。' : kind === 'delete' ? '请先移除这个工作空间里的微信账号。' : '退出后，你将无法访问这个工作空间。'}</Typography.Text>
      <Button danger={kind !== 'transfer'} onClick={() => setAction(kind)}>{labels[kind]}</Button>
    </div>)}</section>
    <div aria-live="polite">{notice}</div>
    {action && <SettingsDialog key={workspace.tenant_id + action} workspace={workspace} action={action} close={() => setAction(undefined)} done={() => {
      setAction(undefined)
      if (action === 'leave' || action === 'delete') return onExit()
      setNotice(action === 'rename' ? '工作空间名称已更新。' : '所有权已转让。')
      onChanged()
    }} />}
  </>
}
