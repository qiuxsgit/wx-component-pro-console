import { useState } from 'react'
import { Alert, Button, Descriptions, Input, Modal, Select, Space, Table, Tag, Typography } from 'antd'
import { useRequest } from '../lib/useRequest'
import { workspacePath, type WorkspaceDetail } from '../lib/model'
import { PageHeading, RequestError } from '../ui'

type Template = { template_id: string; user_version: string; user_desc: string; template_type: number; source_miniprogram: string }
type Log = { id: string; actor_name: string; actor_type: number; actor_id: string; authorizer_appid: string; action: string; result: number; error_code: number; detail: unknown; created_at: string; request_id: string; ip: string }

export function Templates({ workspace }: { workspace: WorkspaceDetail }) {
  const [result, retry] = useRequest<{ items: Template[] }>(`${workspacePath(workspace.tenant_id)}/templates`)
  const [page, setPage] = useState(1)
  const [kind, setKind] = useState('all')
  const rows = result.status === 'success' ? result.data.items.filter(row => kind === 'all' || Number(kind) === row.template_type) : []
  return <><PageHeading title="代码模板" />{result.status === 'error' ? <RequestError error={result.error} retry={retry} /> : <section className="table-panel">
      <div className="table-tools"><Select aria-label="模板类型" value={kind} onChange={value => { setKind(value); setPage(1) }} options={[
        { label: '全部模板', value: 'all' }, { label: '普通模板', value: '0' }, { label: '标准模板', value: '1' },
      ]} /></div>
      <Table<Template> size="small" rowKey="template_id" loading={result.status === 'loading'} dataSource={rows}
        pagination={{ current: page, pageSize: 10, onChange: setPage, hideOnSinglePage: true, showSizeChanger: false }} columns={[
        { title: '序号', width: 64, render: (_, __, i) => (page - 1) * 10 + i + 1 },
        { title: '来源小程序', dataIndex: 'source_miniprogram' },
        { title: '模板 ID', dataIndex: 'template_id', render: (id: string) => <Typography.Text copyable>{id}</Typography.Text> },
        { title: '版本', dataIndex: 'user_version' }, { title: '说明', dataIndex: 'user_desc' },
      ]} />
    </section>}</>
}

const actionNames: Record<string, string> = {
  'mp.subscribe.manage': '管理订阅消息模板',
  'mp.subscribe.send': '测试发送订阅消息',
  'integration.messages.send': '业务消息代发',
  'open_account.delete': '删除开放平台账号记录',
  'open_account.rename': '修改开放平台账号名称',
  'open_account.refresh': '核实开放平台绑定',
  'open_account.create': '注册并绑定开放平台账号',
  'open_account.bind': '绑定开放平台账号',
  'open_account.unbind': '解绑开放平台账号',
}

export function OperationLogs({ workspace, recent = false }: { workspace: WorkspaceDetail; recent?: boolean }) {
  const [selection, setSelection] = useState<Log>()
  const [actor, setActor] = useState('0')
  const [appid, setAppid] = useState('')
  const [actorId, setActorId] = useState('')
  const [dates, setDates] = useState({ from: '', to: '' })
  const [query, setQuery] = useState({ actor_type: '0', authorizer_appid: '', actor_id: '', from: '', to: '' })
  const [page, setPage] = useState(1)
  const params = new URLSearchParams({ ...query, limit: recent ? '4' : '50', offset: String((page - 1) * 50) })
  const allowed = workspace.permissions.includes('oplog.view')
  const [result, retry] = useRequest<{ items: Log[]; total: number }>(allowed ? `${workspacePath(workspace.tenant_id)}/oplog?${params}` : null)
  if (!allowed) return <Alert type="warning" showIcon title="你没有权限查看操作日志" />
  return <>
    {!recent && <PageHeading title="操作日志" />}
    <section className="table-panel">{!recent && <Space className="table-tools" wrap>
      <Input aria-label="授权方 AppID" placeholder="授权方 AppID" value={appid} onChange={event => setAppid(event.target.value)} />
      <Input aria-label="操作者 ID" placeholder="操作者 ID" value={actorId} onChange={event => setActorId(event.target.value)} />
      <Select aria-label="操作者类型" value={actor} onChange={setActor} options={[{ label: '全部操作者', value: '0' }, { label: '平台运营', value: '1' }, { label: '工作空间成员', value: '2' }, { label: '访问密钥', value: '3' }]} />
      <Input aria-label="开始日期" type="date" value={dates.from} onChange={event => setDates({ ...dates, from: event.target.value })} />
      <Input aria-label="结束日期" type="date" value={dates.to} onChange={event => setDates({ ...dates, to: event.target.value })} />
      <Button onClick={() => {
        setPage(1)
        setQuery({ actor_type: actor, authorizer_appid: appid.trim(), actor_id: actorId.trim(),
          from: dates.from ? new Date(`${dates.from}T00:00:00`).toISOString() : '', to: dates.to ? new Date(`${dates.to}T23:59:59.999`).toISOString() : '' })
      }}>查询</Button>
    </Space>}
      {result.status === 'error' ? <RequestError error={result.error} retry={retry} /> : <Table<Log> size="small" rowKey="id" loading={result.status === 'loading'}
        dataSource={result.status === 'success' ? result.data.items : []} pagination={recent ? false : { current: page, pageSize: 50, total: result.status === 'success' ? result.data.total : 0, onChange: setPage, showSizeChanger: false }} columns={[
          { title: '序号', width: 64, render: (_, __, i) => (page - 1) * 50 + i + 1 },
          { title: '操作', dataIndex: 'action', ellipsis: true, render: (action: string) => actionNames[action] ?? action }, { title: '操作者', render: (_, row) => row.actor_type === 3 ? '访问密钥 · ' + row.actor_id : row.actor_name }, { title: 'AppID', dataIndex: 'authorizer_appid', ellipsis: true },
          { title: '结果', dataIndex: 'result', render: (value: number, row) => row.error_code === 50203 ? <Tag color="warning">结果未知</Tag> : <Tag color={value === 1 ? 'success' : 'error'}>{value === 1 ? '成功' : '失败'}</Tag> },
          { title: '时间', dataIndex: 'created_at', render: (value: string) => new Date(value).toLocaleString('zh-CN') },
          { title: '详情', key: 'detail', render: (_, row) => <Button type="link" size="small" onClick={() => setSelection(row)}>查看详情</Button> },
        ]} />}
    </section>
    <Modal centered title="操作详情" open={Boolean(selection)} onCancel={() => setSelection(undefined)} footer={null}>
      {selection && <><Descriptions column={1} items={[
        { key: 'actor', label: '操作者 ID', children: selection.actor_id }, { key: 'ip', label: '来源 IP', children: selection.ip },
        { key: 'error', label: '结果子码', children: selection.error_code || '—' },
        { key: 'request', label: '请求 ID', children: <Typography.Text copyable>{selection.request_id}</Typography.Text> },
      ]} /><pre className="log-data">{JSON.stringify(selection.detail, null, 2)}</pre></>}
    </Modal>
  </>
}
