import { useState } from 'react'
import { Alert, Button, Flex, Form, Input, Modal, Select, Space, Table, Tabs, Typography } from 'antd'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { focusFormError } from '../../lib/accountForms'
import { errorText } from '../../lib/api'
import { authorizerPath, roleLabels, workspacePath, type Role, type WeChatAccount, type WorkspaceDetail } from '../../lib/model'
import { assignMembers, projectsPath, readProjectFile, saveProject, type Project, type ProjectFields, type ProjectsResult } from '../../lib/projects'
import { useRequest } from '../../lib/useRequest'
import { Loading, PageHeading, RequestError } from '../../ui'
import { ProjectProfileTab } from './ProjectProfile'
import { Files } from './Files'
import { IconPicker, ProjectIcon } from './ProjectIcon'

type Action = { kind: 'create' } | { kind: 'edit' | 'assign'; project: Project }
type Props = { workspace: WorkspaceDetail; accounts: WeChatAccount[] }
type Member = { account_id: string; phone: string; role: Role }
const titles = { create: '新建项目', edit: '编辑基本信息', assign: '分配成员' }

export function ProjectDialog({ workspace, accounts, action, close, saved }: Props & {
  action: Action; close: () => void; saved: () => void
}) {
  const tid = workspace.tenant_id
  const project = action.kind === 'create' ? undefined : action.project
  const assign = action.kind === 'assign'
  const [members, retry] = useRequest<Member[]>(assign ? `${workspacePath(tid)}/members` : null)
  const [form] = Form.useForm<ProjectFields>()
  const [icon, setIcon] = useState<File | null>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const accountOptions = accounts.filter(a => a.auth_status === 1 && [1, 2].includes(a.account_type))
    .map(a => ({ value: a.appid, label: [a.nick_name, a.appid].filter(Boolean).join(' · ') }))

  async function save(fields: ProjectFields) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      if (action.kind === 'assign') {
        await assignMembers(tid, action.project, fields.member_ids ?? [])
      } else {
        const appids = form.isFieldTouched('appids') ? fields.appids ?? [] : undefined
        const icon_image = icon === null ? '' : icon ? await readProjectFile(icon, false) : undefined
        await saveProject(tid, workspace.role, { ...fields, appids, icon_image }, project)
      }
      saved()
    } catch (e) { setError(errorText(e)) } finally { setBusy(false) }
  }

  return <Modal open centered title={titles[action.kind]} okText={project ? '保存' : '创建'} cancelText="取消" confirmLoading={busy}
    okButtonProps={{ disabled: assign && members.status !== 'success' }} onCancel={() => !busy && close()} onOk={() => form.submit()}>
    <Form form={form} disabled={busy} layout="vertical" initialValues={project} onFinish={save}
      onFinishFailed={({ errorFields }) => focusFormError(form, errorFields[0].name)}>
      {assign ? <>
        <p>所有者始终可访问「{project?.name}」。其他成员还需具备对应角色权限。移除分配后，成员和其令牌将无法访问此项目。</p>
        {members.status === 'error' ? <RequestError error={members.error} retry={retry} /> :
          <Form.Item name="member_ids" label="项目成员">
            <Select mode="multiple" allowClear showSearch={{ optionFilterProp: 'label' }} placeholder="选择成员" loading={members.status === 'loading'}
              options={members.status === 'success' ? members.data.map(m => ({ value: m.account_id, label: m.phone + ' · ' + roleLabels[m.role], disabled: m.role === 'owner' })) : []} />
          </Form.Item>}
      </> : <>
        <Form.Item name="name" label="项目名称" rules={[
          { required: true, whitespace: true, message: '请输入项目名称' },
          { pattern: /^(?!\.{1,2}$)(?!\s)(?!.*\s$)[^/\\]+$/, message: '请去掉路径分隔符、首尾空格，或更换名称' },
        ]}><Input maxLength={128} /></Form.Item>
        <Form.Item label="图标">
          <IconPicker tid={tid} project={project} value={icon} onChange={setIcon} disabled={busy} />
        </Form.Item>
        <Form.Item name="description" label="简介"><Input.TextArea rows={3} maxLength={4000} /></Form.Item>
        {workspace.role !== 'user' && <Form.Item name="appids" label="关联微信账号" extra="可关联多个账号，关联不会改变项目或微信账号的访问权限。">
          <Select mode="multiple" options={accountOptions} allowClear showSearch={{ optionFilterProp: 'label' }} placeholder="按名称或 AppID 搜索" />
        </Form.Item>}
      </>}
      <div className="profile-feedback" aria-live="polite">{error && <Alert type="error" title={error} showIcon />}</div>
    </Form>
  </Modal>
}

export function Projects({ workspace, accounts, projects: result, reloadProjects: reload }: Props & {
  projects: ProjectsResult; reloadProjects: () => void
}) {
  const tid = workspace.tenant_id
  const path = projectsPath(tid)
  const { pid } = useParams()
  const [query, setQuery] = useSearchParams()
  const profile = query.get('tab') === 'profile'
  const can = (key: string) => workspace.role === 'owner' || workspace.permissions.includes('project.' + key)
  const [search, setSearch] = useState('')
  const [action, setAction] = useState<Action>()
  const [notice, setNotice] = useState('')
  const projects = result.status === 'success' ? result.data.items : []
  const selected = can('read') ? projects.find(p => p.id === pid) : undefined
  const filtered = projects.filter(p => p.name.toLowerCase().includes(search.trim().toLowerCase()))
  const names = new Map(accounts.map(a => [a.appid, a.nick_name || a.appid]))

  function actions(project: Project) {
    return <Space size={0}>
      {can('edit') && <Button type="link" size="small" onClick={() => setAction({ kind: 'edit', project })}>{pid ? '编辑基本信息' : '编辑项目'}</Button>}
      {can('assign') && <Button type="link" size="small" onClick={() => setAction({ kind: 'assign', project })}>分配成员</Button>}
    </Space>
  }

  return <>
    <PageHeading title={selected ? <><ProjectIcon tid={tid} project={selected} />{selected.name}</> : '项目'}
      subtitle={selected && <Flex gap={8} align="center" wrap>
        关联微信账号 {selected.appids.length ? selected.appids.map(id => names.has(id) ?
          <Link key={id} to={authorizerPath(tid, id)} title={id}>{names.get(id)}</Link> : <span key={id}>{id}</span>) : '—'}
        <span>更新于 {new Date(selected.updated_at).toLocaleString()}</span>
      </Flex>} action={selected ? actions(selected) : can('create') &&
        <Button type="primary" onClick={() => setAction({ kind: 'create' })}>新建项目</Button>} />
    {!can('read') ? <Alert type="info" showIcon title={notice + '你还没有查看项目的权限，请联系所有者。'} /> :
      result.status === 'error' ? <RequestError error={result.error} retry={reload} /> : result.status === 'loading' ? <Loading /> :
      pid ? (selected ? <>
        <Tabs activeKey={profile ? 'profile' : 'library'} onChange={tab => setQuery(tab === 'profile' ? { tab } : {})}
          tabBarExtraContent={<Link to={path}>返回项目列表</Link>}
          items={[{ key: 'library', label: '项目资料库' }, { key: 'profile', label: '项目档案' }]} />
        {profile ? <ProjectProfileTab key={pid} tid={tid} pid={pid} editable={can('edit')} revision={selected.version} onSaved={reload} /> :
          <Files key={pid} onSaved={reload} tid={tid} project={selected} editable={can('edit')} />}
      </> :
        <Alert type="warning" title="此项目不存在或已取消分配。" action={<Link to={path}>返回项目列表</Link>} />) :
      <>
      <Flex className="project-tools" align="center" justify="space-between">
        <Input.Search allowClear aria-label="搜索项目名称" placeholder="搜索项目名称" value={search} onChange={e => setSearch(e.target.value)} />
        <span className="subtle">共 {filtered.length} 个项目</span>
      </Flex>
      <div className="table-panel"><Table<Project> size="small" rowKey="id" pagination={false} dataSource={filtered}
        locale={{ emptyText: search.trim() ? '没有找到匹配的项目，请更换关键词。' : '暂无可访问的项目' }} columns={[
          { title: '序号', width: 64, render: (_, _p, index) => index + 1 },
          { title: '项目', ellipsis: true, render: (_, p) => <><Link to={`${path}/${p.id}`}><ProjectIcon tid={tid} project={p} />{p.name}</Link>
            {p.description && <div><Typography.Text type="secondary" ellipsis={{ tooltip: p.description }} style={{ maxWidth: 240 }}>{p.description}</Typography.Text></div>}</> },
          { title: '关联微信账号', ellipsis: { showTitle: true }, render: (_, p) => p.appids.map(id => names.get(id) ?? id).join('、') || '—' },
          { title: '创建人 ID', dataIndex: 'creator_id' },
          { title: '创建时间', render: (_, p) => new Date(p.created_at).toLocaleString() },
          { title: '更新时间', render: (_, p) => new Date(p.updated_at).toLocaleString() },
          ...(can('edit') || can('assign') ? [{ title: '操作', width: 170, render: (_: unknown, p: Project) => actions(p) }] : []),
        ]} /></div></>}
    {action && <ProjectDialog workspace={workspace} accounts={accounts} action={action} close={() => setAction(undefined)}
      saved={() => { setAction(undefined); setNotice('项目已保存。'); reload() }} />}
  </>
}
