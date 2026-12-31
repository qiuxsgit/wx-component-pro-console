import { useState } from 'react'
import { Alert, Button, Checkbox, Flex, Form, Input, Modal, Radio, Select, Space, Spin, Table, Tabs, Tag, Typography } from 'antd'
import { AppstoreOutlined, FileTextOutlined, FolderOutlined, RightOutlined, TeamOutlined, WechatOutlined } from '@ant-design/icons'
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
type Option = [key: string, label: string, description?: string]
const categories: { title: string; icon: React.ReactNode; groups: Record<string, Option[]> }[] = [
  { title: '工作空间与团队', icon: <TeamOutlined />, groups: {
    工作空间: [
      ['tenant.update', '工作空间资料', '修改工作空间资料。'],
      ['access_key.manage', '管理访问密钥、策略与账号绑定'],
      ['oplog.view', '操作日志', '查看工作空间的操作日志。'],
    ],
    团队管理: [
      ['member.manage', '管理成员', '邀请、移除普通成员或撤回邀请。'],
      ['member.assign', '分配账号', '为普通成员分配微信账号。'],
    ],
  } },
  { title: '项目', icon: <FolderOutlined />, groups: {
    项目协作: [
      ['project.read', '项目查看', '查看已分配的项目和资料。'],
      ['project.edit', '项目编辑', '编辑项目和资料。'],
      ['project.create', '创建项目', '新建工作空间项目。'],
      ['project.assign', '分配项目成员', '调整成员的项目分配。'],
    ],
  } },
  { title: '微信账号', icon: <WechatOutlined />, groups: {
    微信账号: [
      ['authorizer.authorize', '账号授权', '添加账号、重新授权和同步资料。'],
      ['mp.registration.manage', '注册小程序', '办理企业、个人和复用公众号主体注册，查看工作空间内的注册记录。'],
      ['open_account.manage', '注册和绑定开放平台账号', '核实、注册和绑定开放平台账号。仅所有者可改名和解绑。'],
      ['authorizer.unbind', '移除账号', '将微信账号移出工作空间。'],
      ['dispatch.manage', '事件转发', '管理转发地址、开关和密钥。'],
      ['token.refresh', '刷新令牌', '手动刷新微信账号令牌。'],
    ],
  } },
  { title: '公众号运营', icon: <FileTextOutlined />, groups: {
    账号资料: [['oa.profile.manage', '公众号基本信息', '修改公众号和服务号的头像与简介。']],
    内容与发布: [
      ['oa.content.manage', '内容管理', '管理素材、编辑草稿、推送到微信和发送手机预览。'],
      ['oa.publish', '图文发布', '从微信草稿立即或定时公开发布，不推送给粉丝。'],
      ['oa.mass.send', '图文群发', '向粉丝群发图文，管理定时群发、异常任务和群发设置。'],
      ['oa.publish.delete', '图文删除', '删除已发布或已群发的图文，原有文章链接将失效。'],
    ],
    粉丝与数据: [
      ['oa.fans.view', '粉丝查看', '查看粉丝资料、OpenID 和 UnionID，筛选群发对象。'],
      ['oa.fans.manage', '粉丝管理', '同步粉丝，维护本地及微信备注、标签和关联关系。'],
      ['oa.analytics.view', '数据分析', '查看账号概览、单篇图文数据和群发送达明细。'],
    ],
    菜单与消息: [
      ['oa.miniprogram.manage', '小程序关联管理', '发起公众号与小程序的关联及解除申请。'],
      ['oa.menu.manage', '菜单管理', '管理菜单草稿，编辑默认和个性化公众号菜单。'],
      ['oa.menu.publish', '菜单发布', '发布和下线菜单。'],
      ['oa.reply.manage', '自动回复', '管理自动回复，包括关注、关键词和消息回复。'],
    ],
    服务号通知: [
      ['oa.subscribe.manage', '管理订阅通知模板', '选用和删除服务号订阅通知模板。'],
      ['oa.subscribe.send', '发送订阅通知', '向已订阅的用户测试发送服务号订阅通知。'],
      ['oa.template.manage', '管理模板消息', '按编号添加和删除服务号消息模板。'],
      ['oa.template.send', '发送模板消息', '向关注用户测试发送服务号模板消息。'],
    ],
    开放接口: [['oa.access_key.manage', '访问密钥', '管理公众号开放接口访问密钥。']],
  } },
  { title: '小程序管理', icon: <AppstoreOutlined />, groups: {
    数据分析: [
      ['mp.users.view', '查看小程序用户', '查看和复制 OpenID、UnionID，查看换码时间和次数。'],
      ['mp.analytics.view', '查看小程序访问分析', '查看访问趋势、来源、留存、页面表现和用户画像。'],
      ['mp.ad_revenue.view', '查看小程序广告收益', '查看流量主收益、广告位表现与结算记录。可独立授权。'],
    ],
    小程序管理: [
      ['mp.code.commit', '提交代码', '向小程序提交模板代码。'],
      ['mp.filing.manage', '办理认证与备案', '填写申请、上传证明、发起核验和提交。查看或复用原件需另行授权。'],
      ['mp.material.view', '查看和复用资料', '查看、添加和复用整个工作空间的认证与备案资料，包含证件原件。'],
      ['mp.material.delete', '删除资料', '删除工作空间内的资料及原件。仅管理员可获授权，同时需要查看权限。'],
      ['mp.profile.manage', '基本信息', '管理小程序资料和搜索设置。'],
      ['mp.privacy.manage', '隐私保护指引', '编辑小程序开发版隐私保护指引及补充文件。'],
      ['mp.category.manage', '服务类目', '管理服务类目和资质。'],
      ['mp.subscribe.manage', '管理订阅消息模板', '选用和删除小程序订阅消息模板。'],
      ['mp.subscribe.send', '发送订阅消息', '向已订阅的用户测试发送小程序订阅消息。'],
      ['mp.audit', '版本审核', '管理版本审核。'],
      ['mp.release', '版本发布', '发布及回退小程序版本。'],
    ],
  } },
]
const labels = new Map(categories.flatMap(c => Object.values(c.groups).flat().map(([key, name]) => [key, name] as const)))

function RolePanel({ path, owner, onChanged }: { path: ApiPath; owner: boolean; onChanged?: () => void }) {
  const [role, setRole] = useState<Role>('user')
  const [category, setCategory] = useState('公众号运营')
  const [showMembers, setShowMembers] = useState(false)
  const [members, retryMembers] = useRequest<Member[]>(`${path}/members`)
  const [catalog, retryCatalog] = useRequest<Permission[]>(`${path}/permission-catalog`)
  const permissionPath: ApiPath = `${path}/roles/${role}/permissions`
  const [keys, retryKeys] = useRequest<{ permissions: string[] }>(role === 'owner' ? null : permissionPath)
  const [drafts, setDrafts] = useState<Partial<Record<Role, string[]>>>({})
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const current = keys.status === 'success' ? keys.data.permissions : []
  const selected = drafts[role] ?? current
  const added = selected.filter(key => !current.includes(key))
  const removed = current.filter(key => !selected.includes(key))
  const changes = added.length + removed.length
  const affected = members.status === 'success' ? members.data.filter(m => m.role === role) : []
  const has = (key: string) => role === 'owner' || selected.includes(key)
  const permissions = new Map(catalog.status === 'success' ? catalog.data.map(p => [p.key, p]) : [])
  const groups = categories.find(c => c.title === category)!.groups
  function toggle(key: string, checked: boolean) {
    const next = checked ? [...selected, key] : selected.filter(k => k !== key && !(key === 'mp.material.view' && k === 'mp.material.delete'))
    if (checked && key === 'mp.material.delete' && !has('mp.material.view')) next.push('mp.material.view')
    const changed = next.length !== current.length || next.some(k => !current.includes(k))
    setDrafts({ ...drafts, [role]: changed ? next : undefined })
    setMessage('')
  }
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
    <Flex align="center" gap={8}>
      <Radio.Group value={role} onChange={e => { setRole(e.target.value); setMessage('') }} optionType="button"
        options={(['owner', 'admin', 'user'] as const).map(value => ({ value, label: <>{roleLabels[value]}{drafts[value] && <Typography.Text type="warning" aria-label="未保存"> •</Typography.Text>}</> }))} />
      {members.status === 'success' && <Button type="link" onClick={() => setShowMembers(true)}>{affected.length} 位{roleLabels[role]} <RightOutlined /></Button>}
      <div style={{ flex: 1 }} />
      {owner && role !== 'owner' && <>
        {changes > 0 && keys.status === 'success' && <>
          <Typography.Text type="warning">{changes} 项未保存</Typography.Text>
          <Button onClick={() => { setDrafts({ ...drafts, [role]: undefined }); setMessage('') }}>撤销修改</Button>
        </>}
        <Button type="primary" disabled={!changes || keys.status !== 'success' || catalog.status !== 'success' || members.status !== 'success'} onClick={() => { setMessage(''); setConfirm(true) }}>保存角色权限</Button>
      </>}
    </Flex>
    <p>{role === 'owner' ? '所有者拥有全部权限，无需配置。' : role === 'user' ? '账号和项目权限仅适用于已分配的对象。认证与备案资料库权限适用于整个工作空间。' : '管理员可访问工作空间内的全部微信账号，项目需另行分配。'}</p>
    {members.status === 'error' && <RequestError error={members.error} retry={retryMembers} />}
    {catalog.status === 'error' ? <RequestError error={catalog.error} retry={retryCatalog} /> : role !== 'owner' && keys.status === 'error' ? <RequestError error={keys.error} retry={retryKeys} /> :
      catalog.status !== 'success' || (role !== 'owner' && keys.status !== 'success') ? <Spin /> :
      <div className="role-permissions">
        <nav aria-label="权限分组">
          {categories.map(c => {
            const items = Object.values(c.groups).flat().filter(([key]) => permissions.has(key) && (role !== 'user' || permissions.get(key)?.ceiling === 'user'))
            return <Button key={c.title} icon={c.icon} type="text" aria-pressed={c.title === category} onClick={() => setCategory(c.title)}>
              {c.title}<small>{items.length ? `${items.filter(([key]) => has(key)).length} / ${items.length}` : '仅管理员'}</small>
            </Button>
          })}
        </nav>
        <div>{Object.entries(groups).map(([title, options]) => <section key={title}>
          <h3>{title}</h3>
          <div className="role-options">{options.filter(([key]) => permissions.has(key)).map(([key, name, description]) => {
            const locked = role === 'user' && permissions.get(key)?.ceiling !== 'user'
            return <div key={key}>
              <Checkbox checked={has(key)} disabled={!owner || role === 'owner' || locked} onChange={e => toggle(key, e.target.checked)}>
                <b>{name}</b>
                {locked ? <small>仅管理员及以上</small> : added.includes(key) ? <Tag color="success">将授予</Tag> : removed.includes(key) && <Tag color="warning">将收回</Tag>}
              </Checkbox>
              {description && <p>{description}</p>}
              {key === 'oa.mass.send' && has(key) && !has('oa.fans.view') && <Typography.Text type="warning">指定粉丝群发还需要「粉丝查看」。</Typography.Text>}
            </div>
          })}</div>
        </section>)}</div>
      </div>}
    <div aria-live="polite" style={{ minHeight: 24 }}>{!confirm && message}</div>
    <Modal open={showMembers} centered width={640} title={`${roleLabels[role]} · ${affected.length} 人`} footer={null} onCancel={() => setShowMembers(false)}>
      <Table<Member> rowKey="account_id" dataSource={affected.map((m, i) => ({ ...m, ordinal: i + 1 }))} size="small" pagination={{ hideOnSinglePage: true, pageSize: 10 }}
        columns={[{ title: '序号', dataIndex: 'ordinal' }, { title: '成员手机号', dataIndex: 'phone' }, { title: '角色', render: () => roleLabels[role] },
          { title: '账号范围', render: () => role === 'user' ? '已分配的微信账号' : '全部微信账号' }]} />
    </Modal>
    <Modal open={confirm} centered width={540} title="保存角色权限" okText="确认保存" cancelText="取消" confirmLoading={busy} onOk={save} onCancel={() => !busy && setConfirm(false)}>
      <Flex vertical gap={12}>
        <div>将更新「{roleLabels[role]}」的权限，影响该角色下的全部 <b>{affected.length}</b> 位成员。</div>
        {added.length > 0 && <div><Typography.Text type="success">授予 </Typography.Text>{added.map(key => <Tag key={key}>{labels.get(key) ?? key}</Tag>)}</div>}
        {removed.length > 0 && <div><Typography.Text type="warning">收回 </Typography.Text>{removed.map(key => <Tag key={key}>{labels.get(key) ?? key}</Tag>)}</div>}
        {removed.some(key => ['oa.mass.send', 'oa.publish', 'oa.fans.view'].includes(key)) && <Alert type="warning" showIcon title="定时任务执行前会重新核验权限。创建人缺少所需权限时，任务将暂停。" />}
        {added.includes('oa.publish.delete') && <Alert type="warning" showIcon title="删除已发布或已群发的图文会使原链接失效。" />}
      </Flex>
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
