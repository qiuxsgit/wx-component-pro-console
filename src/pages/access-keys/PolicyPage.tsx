import { useState, type ReactNode } from 'react'
import { Button, Input, Modal, Space, Table, Tabs, Tag, Typography } from 'antd'
import { api, errorText } from '../../lib/api'
import type { Credentials } from '../../lib/accessKeys'
import { workspacePath, type WeChatAccount } from '../../lib/model'
import { searchPolicies, policiesPath, policyPath, type KeyPolicy, type PolicyCatalog, type PolicyKey } from '../../lib/keyPolicies'
import { useRequest } from '../../lib/useRequest'
import { PageHeading, RequestError } from '../../ui'
import { BindingEditor, type BindingDraft } from './BindingEditor'
import { PolicyEditor } from './PolicyEditor'
import { useDialogTrigger } from './useDialogTrigger'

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

function RevokeKey({ tid, row, close, saved }: { tid: string; row: PolicyKey; close: () => void; saved: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function revoke() {
    if (busy) return
    setBusy(true)
    try {
      await api(`${workspacePath(tid)}/access-keys/${row.id}/revoke`, { method: 'POST' })
      saved()
    } catch (cause) { setError(errorText(cause)) } finally { setBusy(false) }
  }
  return <Modal open centered title="吊销密钥" cancelText="取消" okText="吊销密钥" okButtonProps={{ danger: true }}
    confirmLoading={busy} onCancel={() => !busy && close()} onOk={revoke}>
    <p>吊销「{row.name}」后，使用这把密钥的服务将失去全部权限。已签发的微信令牌可能在到期前继续有效。此操作无法撤销。</p>
    <Typography.Text type="danger">{error}</Typography.Text>
  </Modal>
}

export function PolicyPage({ tid, keys, refreshingKeys, reloadKeys, accounts, address, docs, onSaved, showingCredentials }: {
  accounts: WeChatAccount[]; showingCredentials: boolean; onSaved: (credentials?: Credentials) => void
  tid: string; keys: PolicyKey[]; refreshingKeys?: boolean; reloadKeys: () => void; address: ReactNode; docs: ReactNode
}) {
  const [result, reload] = useRequest<PolicyCatalog>(policiesPath(tid), { keepData: true })
  const [editor, setEditor] = useState<{ policy?: KeyPolicy; copy?: boolean }>()
  const [draft, setDraft] = useState<BindingDraft>()
  const [revoking, setRevoking] = useState<PolicyKey>()
  const [related, setRelated] = useState<KeyPolicy>()
  const [tab, setTab] = useState('keys')
  const [search, setSearch] = useState('')
  const catalog = result.status === 'success' ? result.data : undefined
  const refreshing = refreshingKeys || result.status === 'loading' || result.status === 'success' && result.refreshing
  const trigger = useDialogTrigger(!!(draft || editor || revoking || related || showingCredentials || refreshing))
  const labels = new Map(catalog?.actions.map(action => [action.code, action.name]))
  const q = search.trim().toLowerCase()
  const names = new Map(accounts.map(a => [a.appid, a.nick_name]))
  const policyNames = new Map(catalog?.items.map(p => [p.code, p.name]))
  function refresh() { reload(); reloadKeys() }
  return <>
    <PageHeading title="访问密钥" action={<Space>
      {docs}<Button disabled={refreshing || !!editor || !!draft || !!revoking} onClick={refresh}>刷新</Button>
      {tab === 'keys'
        ? <Button type="primary" disabled={!catalog || refreshing} onClick={trigger(() => setDraft({ mode: 'create', bindings: [] }))}>创建密钥</Button>
        : <Button type="primary" disabled={!catalog || refreshing} onClick={trigger(() => setEditor({}))}>创建策略</Button>}
    </Space>} />
    <Tabs activeKey={tab} onChange={setTab} items={[{ key: 'keys', label: '密钥管理' }, { key: 'policies', label: '权限策略' }]} />
    {tab === 'keys' ? <section className="table-panel">
      <div className="table-tools">{address}</div>
      {result.status === 'error' && <RequestError error={result.error} retry={reload} />}
      <Table size="small" rowKey="id" pagination={false} dataSource={keys} loading={refreshingKeys} locale={{ emptyText: '暂无访问密钥' }} columns={[
        { title: '序号', width: 56, render: (_, __, i) => i + 1 },
        { title: '名称 / AccessKey', render: (_, row) => <>{row.name}<div><Typography.Text code copyable>{row.access_key}</Typography.Text></div></> },
        { title: '已绑定策略', render: (_, row) => row.bindings.map(b => policyNames.get(b.policy_code) ?? b.policy_code).join('、') || '无' },
        { title: '微信账号', render: (_, row) => row.accounts.length ? row.accounts.map(a =>
          <div key={a.appid}>{names.get(a.appid) && names.get(a.appid) + ' · '}<Typography.Text copyable>{a.appid}</Typography.Text></div>) : '无' },
        { title: '过期时间', render: (_, row) => row.expires_at ? new Date(row.expires_at).toLocaleString('zh-CN') : '永不过期' },
        { title: '状态', render: (_, row) => row.revoked_at ? <Tag>已吊销</Tag> : row.expires_at && Date.parse(row.expires_at) <= Date.now()
          ? <Tag color="warning">已过期</Tag> : <Tag color="success">有效</Tag> },
        { title: '操作', width: 196, render: (_, row) => !row.revoked_at && <Space size={0}>
          <Button size="small" type="link" disabled={!catalog || refreshing} onClick={trigger(() => setDraft({ mode: 'bindings', row, bindings: row.bindings }))}>绑定策略</Button>
          <Button size="small" type="link" disabled={!catalog || refreshing} onClick={trigger(() => setDraft({ mode: 'edit', row, bindings: row.bindings }))}>编辑</Button>
          <Button size="small" type="link" danger disabled={refreshing} onClick={trigger(() => setRevoking(row))}>吊销</Button>
        </Space> },
      ]} />
    </section> : <section className="table-panel">
      <div className="table-tools"><Input allowClear style={{ width: 320 }} placeholder="搜索策略代码、名称、备注或权限" aria-label="搜索策略"
        value={search} onChange={event => setSearch(event.target.value)} /></div>
      {result.status === 'error' ? <RequestError error={result.error} retry={reload} /> :
        <Table<KeyPolicy> size="small" rowKey="code" pagination={false} loading={refreshing}
          dataSource={catalog && searchPolicies(catalog, q)} locale={{ emptyText: q ? '无匹配项' : '暂无权限策略' }}
          columns={[
            { title: '序号', width: 56, render: (_, __, i) => i + 1 },
            { title: '策略名称 / 代码', render: (_, row) => <div>{row.name}<div><Typography.Text code copyable>{row.code}</Typography.Text></div></div> },
            { title: '类型', width: 90, render: (_, row) => <Tag>{kind[row.kind]}</Tag> },
            { title: '备注', render: (_, row) => row.remark || '—' },
            { title: '包含权限', render: (_, row) => row.document.Statement.map((s, i) => <div key={i}>
              <Typography.Text type={s.Effect === 'Allow' ? 'success' : 'danger'}>{s.Effect === 'Allow' ? '允许' : '拒绝'}</Typography.Text>{' '}
              {s.Action.map(code => labels.get(code) ?? code).join('、')}</div>) },
            { title: '关联密钥', width: 116, render: (_, row) => <Button type="link" size="small" onClick={trigger(() => setRelated(row))}>
              关联密钥 {keys.filter(k => k.bindings.some(b => b.policy_code === row.code)).length}</Button> },
            { title: '操作', width: 132, render: (_, row) => <Space>
              <Button size="small" type="link" disabled={refreshing} onClick={trigger(() => setEditor({ policy: row }))}>{row.kind === 'custom' ? '编辑' : '查看'}</Button>
              <Button size="small" type="link" disabled={refreshing} onClick={trigger(() => setEditor({ policy: row, copy: true }))}>复制</Button>
            </Space> },
          ]} />}
    </section>}
    {revoking && <RevokeKey tid={tid} row={revoking} close={() => setRevoking(undefined)} saved={() => { setRevoking(undefined); reloadKeys() }} />}
    {draft && catalog && <BindingEditor {...draft} tid={tid} accounts={accounts} catalog={catalog}
      onChange={bindings => setDraft({ ...draft, bindings })}
      onClose={created => { setDraft(undefined); if (created) reload() }}
      onSaved={credentials => { setDraft(undefined); reload(); onSaved(credentials) }} />}
    {related && <RelatedKeys tid={tid} policy={related} close={() => setRelated(undefined)} />}
    {editor && catalog && <PolicyEditor tid={tid} catalog={catalog} {...editor} onClose={() => setEditor(undefined)}
      onSaved={() => { setEditor(undefined); refresh() }} />}
  </>
}
