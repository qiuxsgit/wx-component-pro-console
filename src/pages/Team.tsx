import { useState } from 'react'
import { Alert, Button, Checkbox, Flex, Form, Input, Modal, Radio, Select, Space, Spin, Table, Tabs, Tag, Typography } from 'antd'
import { useNavigate } from 'react-router-dom'
import { ApiError, api, errorText, type ApiPath } from '../lib/api'
import { roleLabels, workspacePath, type Invitation, type Role, type WeChatAccount, type WorkspaceDetail } from '../lib/model'
import { PageHeading } from '../ui'
import { useRequest } from '../lib/useRequest'

type Section = 'members' | 'invitations' | 'roles'
type Member = { account_id: string; role: Role; phone: string; created_at: string }
type Sent = Invitation & { phone: string }
type Action = { kind: 'invite' } | { kind: 'revoke'; item: Sent } | { kind: 'assign' | 'role' | 'remove'; item: Member }
const actionLabels = { invite: '发送邀请', revoke: '撤回邀请', assign: '保存分配', role: '修改角色', remove: '移除成员' }
const roleOptions = (['admin', 'user'] as const).map(value => ({ value, label: roleLabels[value] }))

function RequestError({ error, retry }: { error: unknown; retry: () => void }) {
  return <Alert type="error" title={errorText(error)} action={<Button onClick={retry}>重试</Button>} />
}

export function TeamDialog({ action, path, owner, close, done }: { action: Action; path: ApiPath; owner: boolean; close: () => void; done: () => void }) {
  const assignmentPath: ApiPath | null = action.kind === 'assign' ? `${path}/members/${action.item.account_id}/authorizers` : null
  const [assigned, retryAssigned] = useRequest<{ appids: string[] }>(assignmentPath)
  const [accounts, retryAccounts] = useRequest<{ items: WeChatAccount[] }>(action.kind === 'assign' ? `${path}/authorizers` : null)
  const [selection, setSelection] = useState<string[]>()
  const [role, setRole] = useState<Role>(action.kind === 'role' ? action.item.role : 'user')
  const [phone, setPhone] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const selected = selection ?? (assigned.status === 'success' ? assigned.data.appids ?? [] : [])
  const ready = action.kind === 'assign' ? assigned.status === 'success' && accounts.status === 'success'
    : action.kind === 'role' ? role !== action.item.role : true
  async function save() {
    if (busy || !ready) return
    if (action.kind === 'invite' && !/^1[3-9]\d{9}$/.test(phone.trim())) { setError('请输入有效的手机号。'); return }
    setBusy(true)
    setError('')
    try {
      switch (action.kind) {
        case 'invite': await api(`${path}/invitations`, { method: 'POST', body: { phone: phone.trim(), role } }); break
        case 'revoke': await api(`${path}/invitations/${action.item.id}`, { method: 'DELETE' }); break
        case 'assign': await api(assignmentPath!, { method: 'PUT', body: { appids: selected } }); break
        case 'role': await api(`${path}/members/${action.item.account_id}`, { method: 'PATCH', body: { role } }); break
        case 'remove': await api(`${path}/members/${action.item.account_id}`, { method: 'DELETE' }); break
      }
      done()
    } catch (cause) {
      const subCode = cause instanceof ApiError ? cause.subCode : undefined
      setError(subCode === 40905 ? '这个手机号已是工作空间成员。' : subCode === 40906 ? '这个手机号已有待处理邀请。' : errorText(cause))
    } finally { setBusy(false) }
  }
  return <Modal open centered title={action.kind === 'invite' ? '邀请成员' : action.kind === 'assign' ? '分配微信账号' : actionLabels[action.kind]} okText={actionLabels[action.kind]}
    onOk={save} confirmLoading={busy} cancelText="取消" onCancel={() => !busy && close()} okButtonProps={{ disabled: !ready, danger: action.kind === 'remove' || action.kind === 'revoke' }}>
    <Form layout="vertical" onFinish={save}>
      {action.kind === 'invite' && <Form.Item label="受邀手机号" htmlFor="invite-phone" help={error || ' '} validateStatus={error ? 'error' : undefined}>
        <Input id="invite-phone" type="tel" maxLength={11} value={phone} onChange={e => { setPhone(e.target.value); setError('') }} />
      </Form.Item>}
      {'item' in action && <p>{action.item.phone} · {roleLabels[action.item.role]}</p>}
      {(action.kind === 'role' || action.kind === 'invite') && <Form.Item label="角色" htmlFor="team-role">
        <Select id="team-role" value={role} options={roleOptions.filter(o => owner || o.value === 'user')} onChange={setRole} />
      </Form.Item>}
      {action.kind === 'role' && role !== action.item.role && <p>{role === 'admin' ? '升为管理员后，该成员可访问全部微信账号，原有账号分配将被清空。' : '改为普通成员后，该成员只能访问分配给自己的微信账号。请重新分配账号。'}</p>}
      {action.kind === 'remove' && <p>移除后，该成员将无法访问此工作空间，其微信账号分配也将被清空。</p>}
      {action.kind === 'revoke' && <p>撤回后，对方无法再接受此邀请。</p>}
      {action.kind === 'assign' && (assigned.status === 'error' ? <RequestError error={assigned.error} retry={retryAssigned} /> :
        accounts.status === 'error' ? <RequestError error={accounts.error} retry={retryAccounts} /> :
        accounts.status === 'success' && assigned.status === 'success' ? <Form.Item label="可管理的微信账号" htmlFor="assigned-accounts" extra="保存后将替换该成员的全部分配。清空选择可移除全部账号。">
          <Select id="assigned-accounts" mode="multiple" allowClear showSearch={{ optionFilterProp: 'label' }} placeholder="选择微信账号" value={selected} onChange={setSelection}
            options={(accounts.data.items ?? []).map(a => ({ value: a.appid, label: a.nick_name ? a.nick_name + ' · ' + a.appid : a.appid }))} />
        </Form.Item> : <Spin />)}
      {action.kind !== 'invite' && <div aria-live="polite" style={{ minHeight: 24 }}><Typography.Text type="danger">{error}</Typography.Text></div>}
    </Form>
  </Modal>
}

type Permission = { key: string; name: string; ceiling: Role }
const groups: Record<string, Record<string, string>> = {
  '工作空间与团队': { 'tenant.update': '修改工作空间资料', 'member.manage': '邀请和移除成员、撤回邀请', 'member.assign': '为成员分配微信账号', 'access_key.manage': '管理访问密钥（可获取微信令牌）', 'oplog.view': '查看操作日志' },
  '项目': { 'project.read': '查看已分配的项目和资料', 'project.edit': '编辑项目和资料', 'project.create': '创建项目', 'project.assign': '分配项目成员' },
  '微信账号': { 'authorizer.authorize': '添加微信账号、重新授权和同步资料', 'authorizer.unbind': '移除微信账号', 'dispatch.manage': '设置事件转发', 'token.refresh': '刷新微信账号令牌' },
  '公众号开放接口': { 'oa.access_key.manage': '管理公众号开放接口访问密钥' },
  '公众号消息': { 'oa.reply.manage': '管理自动回复' },
  '公众号菜单': { 'oa.menu.manage': '管理菜单草稿', 'oa.menu.publish': '发布和下线菜单' },
  '小程序管理': { 'mp.code.commit': '提交模板代码', 'mp.category.manage': '管理服务类目和资质', 'mp.audit': '管理版本审核', 'mp.release': '发布与回退版本' },
}
function RolePanel({ path, owner, onChanged }: { path: ApiPath; owner: boolean; onChanged?: () => void }) {
  const [role, setRole] = useState<Role>('user')
  const [catalog, retryCatalog] = useRequest<Permission[]>(`${path}/permission-catalog`)
  const permissionPath: ApiPath = `${path}/roles/${role}/permissions`
  const [keys, retryKeys] = useRequest<{ permissions: string[] }>(role === 'owner' ? null : permissionPath)
  const [drafts, setDrafts] = useState<Partial<Record<Role, string[]>>>({})
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const current = keys.status === 'success' ? keys.data.permissions : []
  const selected = drafts[role] ?? current
  const changed = selected.length !== current.length || selected.some(key => !current.includes(key))
  async function save() {
    if (busy) return
    setBusy(true)
    setMessage('')
    try {
      await api(permissionPath, { method: 'PUT', body: { permissions: selected } })
      setConfirm(false)
      setDrafts(prev => ({ ...prev, [role]: undefined }))
      retryKeys()
      setMessage('角色权限已保存。')
      onChanged?.()
    } catch (cause) { setMessage(errorText(cause)) } finally { setBusy(false) }
  }
  return <section className="panel">
    <Flex align="center" justify="space-between"><Radio.Group value={role} onChange={e => { setRole(e.target.value); setMessage('') }} optionType="button"
      options={(['owner', 'admin', 'user'] as const).map(value => ({ value, label: roleLabels[value] }))} />
      {owner && role !== 'owner' && <Button type="primary" disabled={!changed || keys.status !== 'success' || catalog.status !== 'success'} onClick={() => { setMessage(''); setConfirm(true) }}>保存角色权限</Button>}</Flex>
    <p>{role === 'owner' ? '所有者拥有完整权限，可以转让或删除工作空间。' : role === 'user' ? '普通成员的权限只适用于分配给自己的微信账号和项目。' : '管理员可访问当前工作空间的微信账号，项目需要单独分配。'}</p>
    {catalog.status === 'error' ? <RequestError error={catalog.error} retry={retryCatalog} /> : role !== 'owner' && keys.status === 'error' ? <RequestError error={keys.error} retry={retryKeys} /> :
      catalog.status !== 'success' || (role !== 'owner' && keys.status !== 'success') ? <Spin /> :
        <Flex gap={40} wrap>{Object.entries(groups).map(([title, labels]) => <section key={title}><h3>{title}</h3><Space orientation="vertical">
          {catalog.data.filter(p => labels[p.key]).map(p => <Checkbox key={p.key} checked={role === 'owner' || selected.includes(p.key)} disabled={!owner || role === 'owner' || (role === 'user' && p.ceiling !== 'user')}
            onChange={e => setDrafts({ ...drafts, [role]: e.target.checked ? [...selected, p.key] : selected.filter(key => key !== p.key) })}>
            {labels[p.key]}{role === 'user' && p.ceiling !== 'user' && '（仅管理员及以上）'}
          </Checkbox>)}</Space></section>)}</Flex>}
    <div aria-live="polite" style={{ minHeight: 24 }}>{!confirm && message}</div>
    <Modal open={confirm} centered title="保存角色权限" okText="确认保存" cancelText="取消" confirmLoading={busy} onOk={save} onCancel={() => !busy && setConfirm(false)}>
      <p>本次保存会替换「{roleLabels[role]}」的整组权限，影响该角色的所有成员。</p>
      <div aria-live="polite" style={{ minHeight: 24 }}><Typography.Text type="danger">{message}</Typography.Text></div>
    </Modal>
  </section>
}

function inviteStatus(i: Sent) {
  if (i.status === 0 && Date.parse(i.expires_at) <= Date.now()) return '已过期'
  return ['待处理', '已接受', '已拒绝', '已撤回'][i.status] ?? '未知'
}

export function Team({ workspace, section, onChanged }: { workspace: WorkspaceDetail; section: Section; onChanged?: () => void }) {
  const path = workspacePath(workspace.tenant_id)
  const navigate = useNavigate()
  const owner = workspace.role === 'owner'
  const manager = owner || workspace.permissions.includes('member.manage')
  const assigner = owner || workspace.permissions.includes('member.assign')
  const [members, retryMembers] = useRequest<Member[]>(section === 'members' ? `${path}/members` : null)
  const [invites, retryInvites] = useRequest<Sent[]>(section === 'invitations' && manager ? `${path}/invitations` : null)
  const [action, setAction] = useState<Action>()
  const [notice, setNotice] = useState('')
  const pagination = { pageSize: 10, showSizeChanger: false, hideOnSinglePage: true }
  function enter(key: string) { void navigate(`${path}/team${key === 'members' ? '' : '/' + key}`) }
  return <>
    <PageHeading title="团队" action={manager && <Button type="primary" onClick={() => setAction({ kind: 'invite' })}>邀请成员</Button>} />
    <Tabs activeKey={section} onChange={enter}
      items={[{ key: 'members', label: '成员' }, ...(manager ? [{ key: 'invitations', label: '发出的邀请' }] : []), { key: 'roles', label: '角色权限' }]} />
    <div className="team-notice" aria-live="polite">{notice}</div>
    {section === 'members' && <section className="table-panel">{members.status === 'error' ? <RequestError error={members.error} retry={retryMembers} /> :
      <Table<Member> rowKey="account_id" size="small" loading={members.status === 'loading'} dataSource={members.status === 'success' ? members.data.map((member, i) => ({ ...member, ordinal: i + 1 })) : []} pagination={pagination} locale={{ emptyText: '暂无成员' }}
        columns={[{ title: '序号', width: 64, dataIndex: 'ordinal' }, { title: '成员手机号', dataIndex: 'phone' }, { title: '角色', render: (_, m) => <Tag>{roleLabels[m.role]}</Tag> },
          { title: '加入时间', render: (_, m) => new Date(m.created_at).toLocaleString('zh-CN') },
          { title: '操作', render: (_, m) => <Space>
            {assigner && m.role === 'user' && <Button type="link" onClick={() => setAction({ kind: 'assign', item: m })}>分配账号</Button>}
            {owner && m.role !== 'owner' && <Button type="link" onClick={() => setAction({ kind: 'role', item: m })}>修改角色</Button>}
            {manager && m.role !== 'owner' && (owner || m.role === 'user') && <Button type="link" danger onClick={() => setAction({ kind: 'remove', item: m })}>移除</Button>}
          </Space> }]} />}</section>}
    {section === 'invitations' && <section className="table-panel">{!manager ? <Alert type="warning" title="你没有权限查看发出的邀请。" /> :
      invites.status === 'error' ? <RequestError error={invites.error} retry={retryInvites} /> :
      <Table<Sent> rowKey="id" size="small" loading={invites.status === 'loading'} dataSource={invites.status === 'success' ? invites.data.map((invite, i) => ({ ...invite, ordinal: i + 1 })) : []} pagination={pagination} locale={{ emptyText: '暂无发出的邀请' }}
        columns={[{ title: '序号', width: 64, dataIndex: 'ordinal' }, { title: '邀请手机号', dataIndex: 'phone' }, { title: '拟加入角色', render: (_, i) => roleLabels[i.role] },
          { title: '状态', render: (_, i) => <Tag>{inviteStatus(i)}</Tag> }, { title: '有效期至', render: (_, i) => new Date(i.expires_at).toLocaleString('zh-CN') },
          { title: '操作', render: (_, i) => inviteStatus(i) === '待处理' && (i.role === 'user' || owner) && <Button type="link" danger onClick={() => setAction({ kind: 'revoke', item: i })}>撤回</Button> }]} />}</section>}
    {section === 'roles' && <RolePanel key={path} path={path} owner={owner} onChanged={onChanged} />}
    {action && <TeamDialog key={path + action.kind} action={action} path={path} owner={owner} close={() => setAction(undefined)} done={() => {
      setAction(undefined)
      if (action.kind === 'invite') enter('invitations')
      retryMembers()
      retryInvites()
      setNotice({ invite: '邀请已发送。对方可使用受邀手机号登录并接受邀请。', revoke: '邀请已撤回。', assign: '微信账号分配已保存。', role: '成员角色已更新。', remove: '成员已移除。' }[action.kind])
    }} />}
  </>
}
