import { useState, type ReactNode } from 'react'
import { Button, Input, Modal, Space, Table, Tabs, Tag, Typography } from 'antd'
import { policiesPath, policyPath, type KeyPolicy, type PolicyCatalog, type PolicyKey } from '../../lib/keyPolicies'
import { useRequest } from '../../lib/useRequest'
import { PageHeading, RequestError } from '../../ui'
import { PolicyEditor } from './PolicyEditor'

const kind = { custom: '自定义', system: '系统', legacy: '迁移' }
type Related = { id: string; name: string; version: number; appids: string[] }
function RelatedKeys({ tid, policy, close }: { tid: string; policy: KeyPolicy; close: () => void }) {
  const [result, reload] = useRequest<{ keys: Related[] }>(policyPath(tid, policy.code))
  return <Modal open centered width={700} title={'关联密钥 · ' + policy.name} onCancel={close}
    styles={{ body: { maxHeight: '65vh', overflow: 'auto' } }} footer={<Button onClick={close}>关闭</Button>}>
    {result.status === 'error' ? <RequestError error={result.error} retry={reload} /> :
      <Table<Related> size="small" rowKey="id" pagination={false} loading={result.status === 'loading'}
        dataSource={result.status === 'success' ? result.data.keys : []} locale={{ emptyText: '暂无关联密钥' }} columns={[
          { title: '序号', width: 56, render: (_, __, i) => i + 1 },
          { title: '密钥名称', dataIndex: 'name' },
          { title: '微信账号', render: (_, row) => row.appids.map(id => <div key={id}>{id}</div>) },
        ]} />}
  </Modal>
}

export function PolicyPage({ tid, keys, refreshingKeys, reloadKeys, address, docs }: {
  tid: string; keys: PolicyKey[]; refreshingKeys?: boolean; reloadKeys: () => void; address: ReactNode; docs: ReactNode
}) {
  const [result, reload] = useRequest<PolicyCatalog>(policiesPath(tid), { keepData: true })
  const [editor, setEditor] = useState<{ policy?: KeyPolicy; copy?: boolean }>()
  const [related, setRelated] = useState<KeyPolicy>()
  const [tab, setTab] = useState('keys')
  const [search, setSearch] = useState('')
  const catalog = result.status === 'success' ? result.data : undefined
  const refreshing = refreshingKeys || result.status === 'loading' || result.status === 'success' && result.refreshing
  const labels = new Map(catalog?.actions.map(action => [action.code, action.name]))
  const q = search.trim().toLowerCase()
  const matches = (p: KeyPolicy) => [p.code, p.name, p.remark, ...p.document.Statement.flatMap(s => s.Action.flatMap(code => [code, labels.get(code)]))]
    .some(value => value?.toLowerCase().includes(q))
  const exact = (p: KeyPolicy) => Number(p.code.toLowerCase() === q)
  function refresh() { reload(); reloadKeys() }
  return <>
    <PageHeading title="访问密钥" action={<Space>
      {docs}<Button disabled={refreshing || !!editor} onClick={refresh}>刷新</Button>
      {tab === 'policies' && <Button type="primary" disabled={!catalog || refreshing} onClick={() => setEditor({})}>创建策略</Button>}
    </Space>} />
    <Tabs activeKey={tab} onChange={setTab} items={[{ key: 'keys', label: '密钥管理' }, { key: 'policies', label: '权限策略' }]} />
    {tab === 'keys' ? <section className="table-panel">
      <div className="table-tools">{address}</div>
      <Table size="small" rowKey="id" pagination={false} dataSource={keys} columns={[
        { title: '序号', width: 56, render: (_, __, i) => i + 1 },
        { title: '名称', dataIndex: 'name' },
        { title: 'AccessKey', dataIndex: 'access_key', render: value => <Typography.Text copyable>{value}</Typography.Text> },
        { title: '已绑定策略', render: (_, row) => row.bindings.map(binding => binding.policy_code).join('、') || '无' },
        { title: '微信账号', render: (_, row) => row.accounts.map(account => account.appid).join('、') || '无' },
        { title: '过期时间', render: (_, row) => row.expires_at ? new Date(row.expires_at).toLocaleString('zh-CN') : '永不过期' },
        { title: '状态', render: (_, row) => row.revoked_at ? '已吊销' : row.expires_at && Date.parse(row.expires_at) <= Date.now() ? '已过期' : '有效' },
      ]} />
    </section> : <section className="table-panel">
      <div className="table-tools"><Input allowClear style={{ width: 320 }} placeholder="搜索策略代码、名称、备注或权限" aria-label="搜索策略"
        value={search} onChange={event => setSearch(event.target.value)} /></div>
      {result.status === 'error' ? <RequestError error={result.error} retry={reload} /> :
        <Table<KeyPolicy> size="small" rowKey="code" pagination={false} loading={refreshing}
          dataSource={catalog?.items.filter(matches).sort((a, b) => exact(b) - exact(a))} locale={{ emptyText: q ? '无匹配项' : '暂无权限策略' }}
          columns={[
            { title: '序号', width: 56, render: (_, __, i) => i + 1 },
            { title: '策略名称 / 代码', render: (_, row) => <div>{row.name}<div><Typography.Text code copyable>{row.code}</Typography.Text></div></div> },
            { title: '类型', width: 90, render: (_, row) => <Tag>{kind[row.kind]}</Tag> },
            { title: '备注', render: (_, row) => row.remark || '—' },
            { title: '包含权限', render: (_, row) => row.document.Statement.map((s, i) => <div key={i}>
              <Typography.Text type={s.Effect === 'Allow' ? 'success' : 'danger'}>{s.Effect === 'Allow' ? '允许' : '拒绝'}</Typography.Text>{' '}
              {s.Action.map(code => labels.get(code) ?? code).join('、')}</div>) },
            { title: '关联密钥', width: 116, render: (_, row) => <Button type="link" size="small" onClick={() => setRelated(row)}>
              关联密钥 {keys.filter(k => k.bindings.some(b => b.policy_code === row.code)).length}</Button> },
            { title: '操作', width: 132, render: (_, row) => <Space>
              <Button size="small" type="link" disabled={refreshing} onClick={() => setEditor({ policy: row })}>{row.kind === 'custom' ? '编辑' : '查看'}</Button>
              <Button size="small" type="link" disabled={refreshing} onClick={() => setEditor({ policy: row, copy: true })}>复制</Button>
            </Space> },
          ]} />}
    </section>}
    {related && <RelatedKeys tid={tid} policy={related} close={() => setRelated(undefined)} />}
    {editor && catalog && <PolicyEditor tid={tid} catalog={catalog} {...editor} onClose={() => setEditor(undefined)}
      onSaved={() => { setEditor(undefined); refresh() }} />}
  </>
}
