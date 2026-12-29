import { useCallback, useEffect, useState } from 'react'
import { ApartmentOutlined, LinkOutlined, PlusOutlined, ReloadOutlined, SearchOutlined } from '@ant-design/icons'
import { Avatar, Button, Input, Segmented, Space, Table, Tag, Tooltip, Typography } from 'antd'
import { Link } from 'react-router-dom'
import { errorText } from '../lib/api'
import { notifyAuthorized } from '../lib/authorization'
import { authorizerPath, workspacePath, type WorkspaceDetail } from '../lib/model'
import {
  accountType, asWeChatAccount, changeBinding, checkedTime, deleteOpenAccount, members, missingPermission, relationship,
  renameOpenAccount, sourceLabels, useOpenAccounts, type BindingAction, type OpenAccountRow, type OpenGroup,
} from '../lib/openAccounts'
import { Loading, PageHeading, RequestError } from '../ui'
import { AuthorizationDialog } from './Accounts'
import { emailAccounts } from './OpenAccountEmail'
import { OpenAccountModal, type AccountDialog } from './OpenAccountModal'

const ordinal = { title: '序号', width: 58, render: (_: unknown, __: unknown, i: number) => i + 1 }
const filters = ['全部', '未绑定', '已绑定', '缺少权限']
const copyID = (id: string) => <Typography.Text className="open-id" copyable>{id}</Typography.Text>
function face(a: OpenAccountRow) {
  return <Tooltip key={a.appid} title={a.name || a.appid}><Avatar size={28} src={a.head_img || undefined}>{a.name?.[0] || '微'}</Avatar></Tooltip>
}

export function OpenAccounts({ workspace, checkedApps }: { workspace: WorkspaceDetail; checkedApps?: Set<string> }) {
  const tid = workspace.tenant_id
  const [result, reload] = useOpenAccounts(tid)
  const [checked] = useState(() => checkedApps ?? new Set<string>())
  const [filter, setFilter] = useState('全部')
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [failures, setFailures] = useState<Record<string, string>>({})
  const [notice, setNotice] = useState('')
  const [dialog, show] = useState<AccountDialog>()
  const [reauth, setReauth] = useState<OpenAccountRow>()
  const data = result.status === 'success' ? result.data : undefined

  const sync = useCallback(async (rows: OpenAccountRow[]) => {
    setBusy(true)
    const errors: Record<string, string> = {}
    for (const row of rows) {
      try {
        await changeBinding(tid, row.appid, { action: 'refresh' })
      } catch (cause) {
        errors[row.appid] = errorText(cause)
      }
    }
    setFailures(previous => {
      const next = { ...previous }
      for (const row of rows) delete next[row.appid]
      return { ...next, ...errors }
    })
    setBusy(false)
    notifyAuthorized(tid)
  }, [tid])

  useEffect(() => {
    if (!data) return
    const candidates = data.accounts.filter(a => a.actions.includes('refresh') && !checked.has(a.appid))
    for (const row of candidates) checked.add(row.appid)
    const rows = candidates.filter(a => a.state === 'unmanaged' || a.state === 'pending' || a.check_failed)
    if (!rows.length) return
    void sync(rows)
  }, [data, checked, sync])

  async function save(appid: string, input: BindingAction) {
    setBusy(true)
    checked.add(appid)
    show(undefined)
    try {
      const result = await changeBinding(tid, appid, input)
      setNotice('')
      setFailures(previous => {
        const next = { ...previous }
        delete next[appid]
        return next
      })
      if (result.state === 'pending') {
        setFilter('全部')
        setQuery(appid)
      }
      if (input.action === 'create' && result.state === 'bound') show({ kind: 'created', appid, openID: result.open_appid })
    } catch (cause) {
      setNotice(errorText(cause))
    } finally {
      setBusy(false)
      reload()
      notifyAuthorized(tid, appid)
    }
  }
  async function saveGroup(request: Promise<void>) {
    setBusy(true)
    try {
      await request
      setNotice('')
    } catch (cause) {
      setNotice(errorText(cause))
    } finally {
      show(undefined)
      setBusy(false)
      reload()
      notifyAuthorized(tid)
    }
  }
  if (result.status === 'error') return <RequestError error={result.error} retry={reload} />
  if (!data) return <Loading />
  const { accounts } = data
  const groups = workspace.role === 'owner' ? data.groups : data.groups.filter(g => members(g, accounts).length)
  const refreshable = accounts.filter(a => a.actions.includes('refresh'))
  const canCreate = accounts.some(a => a.actions.includes('create'))
  const canBind = accounts.some(a => a.actions.includes('bind'))
  const keyword = query.trim().toLowerCase()
  const rows = accounts.filter(a => (filter === '全部' || relationship(a) === filter) &&
    [a.name, a.principal_name, a.appid, a.open_appid].some(value => value?.toLowerCase().includes(keyword)))
  const inUse = new Set(accounts.filter(a => a.state === 'bound' || a.state === 'pending').map(a => a.open_appid))
  const details = (g: OpenGroup) => show({ kind: 'detail', openID: g.open_appid })
  return <div className="open-accounts">
    <PageHeading title="开放平台账号" action={<Space>
      {!!refreshable.length && <Button loading={busy} icon={<ReloadOutlined />} onClick={() => void sync(refreshable)}>同步绑定关系</Button>}
      {canBind && <Button disabled={busy} icon={<LinkOutlined />} onClick={() => show({ kind: 'bind' })}>绑定已有账号</Button>}
      {canCreate && <Button disabled={busy} type="primary" icon={<PlusOutlined />} onClick={() => show({ kind: 'create' })}>注册并绑定</Button>}
    </Space>} />
    <div className="subtle" role="status">{notice ? <Typography.Text type="danger">{notice}</Typography.Text> : <>
      同一用户在绑定到同一开放平台账号的公众号、服务号和小程序中拥有相同的 UnionID。
      {workspace.permissions.includes('access_key.manage') && <Link to={`${workspacePath(tid)}/access-keys`}>设置查询权限</Link>}</>}</div>
    <Table<OpenGroup> className="table-panel" rowKey="id" size="middle" pagination={false} dataSource={groups}
      locale={{ emptyText: '暂无可见的开放平台账号' }} columns={[
        ordinal,
        { title: '开放平台账号', render: (_, g) => <Space><Avatar shape="square" icon={<ApartmentOutlined />} />
          <div><button className="open-name" onClick={() => details(g)}>{g.name || '未命名'}</button>
            <div className="subtle">{sourceLabels[g.source]}
              {g.source === 'created' && emailAccounts(g, accounts).length > 0 &&
                <Button size="small" type="link" disabled={busy} onClick={() => show({ kind: 'email', openID: g.open_appid })}>完善邮箱</Button>}
            </div></div></Space> },
        { title: '开放平台 AppID', dataIndex: 'open_appid', render: copyID },
        { title: '当前可见绑定', render: (_, g) => {
          const list = members(g, accounts)
          return <Space><Avatar.Group>{list.slice(0, 4).map(face)}</Avatar.Group>{list.length} 个账号</Space>
        } },
        { title: '最近核实', dataIndex: 'checked_at', render: checkedTime },
        { title: '操作', render: (_, g) => <Space>
          <Button type="link" disabled={busy} onClick={() => details(g)}>详情</Button>
          {canBind && <Button type="link" disabled={busy} onClick={() => show({ kind: 'bind', openID: g.open_appid })}>绑定账号</Button>}
          {workspace.role === 'owner' && <Tooltip title={inUse.has(g.open_appid) && '请先核实或解绑关联的微信账号'}>
            <Button type="link" danger disabled={busy || inUse.has(g.open_appid)}
              onClick={() => show({ kind: 'delete', id: g.id, openID: g.open_appid })}>删除</Button>
          </Tooltip>}
        </Space> },
      ]} />
    <div className="open-toolbar"><h2>微信账号</h2>
      <Segmented value={filter} onChange={setFilter} options={filters.map(value => ({ value,
        label: `${value} ${accounts.filter(a => value === '全部' || relationship(a) === value).length}` }))} />
      <Input allowClear prefix={<SearchOutlined />} placeholder="搜索名称、主体或 AppID" value={query} onChange={e => setQuery(e.target.value)} />
    </div>
    <Table<OpenAccountRow> className="table-panel" size="middle" rowKey="appid" pagination={false} dataSource={rows}
      locale={{ emptyText: '暂无符合条件的微信账号' }} columns={[
        ordinal,
        { title: '微信账号', render: (_, a) => <Space>{face(a)}<div>
          <Link className="open-name" to={authorizerPath(tid, a.appid)}>{a.name || '未命名'}</Link><div>{copyID(a.appid)}</div></div></Space> },
        { title: '类型', render: (_, a) => accountType(a) },
        { title: '主体名称', render: (_, a) => a.principal_name || '—' },
        { title: '绑定状态', render: (_, a) => <>
          <Tag color={missingPermission(a) || a.state === 'pending' ? 'warning' : a.state === 'bound' ? 'success' : undefined}>{relationship(a)}</Tag>
          {(a.check_failed || failures[a.appid]) && <div><Typography.Text type="danger">{failures[a.appid] || '核实失败'}</Typography.Text>
            <div className="subtle">上次核实 {checkedTime(a.checked_at)}</div></div>}
        </> },
        { title: '所属开放平台账号', render: (_, a) => {
          const g = a.state === 'bound' && groups.find(g => g.open_appid === a.open_appid)
          return g ? <Button type="link" onClick={() => details(g)}>{g.name || g.open_appid}</Button> : a.open_appid ? copyID(a.open_appid) : '—'
        } },
        { title: '操作', render: (_, a) => <Space wrap>
          {a.actions.includes('refresh') && <Button type="link" disabled={busy} onClick={() => void sync([a])}>核实</Button>}
          {a.actions.includes('create') && <Button type="link" disabled={busy} onClick={() => show({ kind: 'create', appid: a.appid })}>注册并绑定</Button>}
          {a.actions.includes('bind') && <Button type="link" disabled={busy} onClick={() => show({ kind: 'bind', appid: a.appid })}>绑定已有</Button>}
          {a.actions.includes('unbind') && <Button type="link" danger disabled={busy} onClick={() => show({ kind: 'unbind', appid: a.appid, openID: a.open_appid })}>解绑</Button>}
          {a.actions.includes('reauthorize') && <Button type="link" onClick={() => setReauth(a)}>重新授权</Button>}
        </Space> },
      ]} />
    {reauth && <AuthorizationDialog workspace={workspace} account={asWeChatAccount(reauth)} onClose={() => setReauth(undefined)} />}
    {dialog && <OpenAccountModal key={dialog.kind} dialog={dialog} data={{ accounts, groups }} owner={workspace.role === 'owner'}
      busy={busy} show={show} change={save}
      rename={(group, name) => saveGroup(renameOpenAccount(tid, group.id, name))}
      remove={group => saveGroup(deleteOpenAccount(tid, group.id))} />}
  </div>
}
