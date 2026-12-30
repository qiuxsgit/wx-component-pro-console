import { useState } from 'react'
import { BookOutlined } from '@ant-design/icons'
import { Alert, Button, Form, Input, Modal, Radio, Select, Space, Switch, Table, Tag, Typography } from 'antd'
import { createAccessKey, type Credentials, type MessageGrants } from '../lib/accessKeys'
import type { PolicyKey } from '../lib/keyPolicies'
import { PolicyPage } from './access-keys/PolicyPage'
import { focusFormError } from '../lib/accountForms'
import { api, errorText, type ApiPath } from '../lib/api'
import { workspacePath, type WeChatAccount } from '../lib/model'
import { useRequest } from '../lib/useRequest'
import { PageHeading, RequestError, useBrand } from '../ui'

const channels = [
  ['allow_subscribe_send', '小程序订阅消息'],
  ['allow_oa_subscribe_send', '服务号订阅通知'],
  ['allow_oa_template_send', '服务号模板消息'],
] as const

type KeyRow = MessageGrants & {
  id: string
  name: string
  access_key: string
  appids: string[]
  expires_at: string | null
  revoked_at: string | null
  allow_unionid: boolean
  allow_code2session: boolean
  version: number
}
type Action = { kind: 'create' } | { kind: 'edit' | 'revoke'; row: KeyRow }
type Fields = MessageGrants & { name: string; appids: string[]; allow_unionid: boolean; allow_code2session: boolean; permanent: boolean; expires?: string }
const titles = { create: '创建密钥', edit: '编辑密钥', revoke: '吊销密钥' }

function localTime(iso: string) {
  const date = new Date(iso)
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 19)
}

function KeyDialog({ action, path, accounts, close, saved }: {
  action: Action; path: ApiPath; accounts: WeChatAccount[]; close: () => void; saved: (pair?: Credentials) => void
}) {
  const [form] = Form.useForm<Fields>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const row = action.kind === 'create' ? undefined : action.row
  const options = accounts.filter(a => a.auth_status === 1).map(a => ({ value: a.appid, label: a.nick_name ? a.nick_name + ' · ' + a.appid : a.appid }))
  const revoke = action.kind === 'revoke'
  async function save(values: Fields) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      if (action.kind === 'revoke') {
        await api(`${path}/${action.row.id}/revoke`, { method: 'POST' })
        saved()
      } else {
        const body = { name: values.name.trim(), appids: values.appids, version: row?.version, allow_unionid: values.allow_unionid, allow_code2session: values.allow_code2session,
          allow_subscribe_send: values.allow_subscribe_send, allow_oa_subscribe_send: values.allow_oa_subscribe_send,
          allow_oa_template_send: values.allow_oa_template_send,
          expires_at: values.permanent ? null : new Date(values.expires!).toISOString() }
        if (row) {
          await api(`${path}/${row.id}`, { method: 'PUT', body })
          saved()
        } else {
          saved(await createAccessKey(path, body))
        }
      }
    } catch (cause) { setError(errorText(cause)) } finally { setBusy(false) }
  }
  return <Modal centered open styles={{ body: { maxHeight: '70vh', overflowY: 'auto' } }} title={titles[action.kind]} onCancel={() => !busy && close()} onOk={() => form.submit()}
    okText={revoke ? '吊销密钥' : row ? '保存' : '创建密钥'} cancelText="取消" confirmLoading={busy}
    okButtonProps={{ danger: revoke, disabled: !revoke && !options.length }}>
    <Form form={form} layout="vertical" onFinish={save} disabled={busy} onFinishFailed={({ errorFields }) => focusFormError(form, errorFields[0].name)}
      initialValues={{ name: row?.name, appids: row?.appids, allow_unionid: row?.allow_unionid ?? false, allow_code2session: row?.allow_code2session ?? false,
        allow_subscribe_send: row?.allow_subscribe_send ?? false, allow_oa_subscribe_send: row?.allow_oa_subscribe_send ?? false,
        allow_oa_template_send: row?.allow_oa_template_send ?? false, permanent: row?.expires_at === null, expires: row?.expires_at && localTime(row.expires_at) }}>
      {revoke ? <>
        <div>允许小程序登录换码 {row?.allow_code2session ? '已开启' : '已关闭'}</div>
        <div>允许查询 UnionID {row?.allow_unionid ? '已开启' : '已关闭'}</div>
        {channels.map(([key, name]) => <div key={key}>允许代发{name} {row?.[key] ? '已开启' : '已关闭'}</div>)}
        <p>吊销「{row?.name}」后，使用此密钥的服务将无法再获取令牌、代发消息{row?.allow_code2session && '、进行小程序登录换码'}{row?.allow_unionid && '或查询 UnionID'}。已获取的微信令牌可能在到期前继续有效。此操作无法撤销。</p>
      </> : <>
        <Form.Item name="name" label="密钥名称" rules={[{ required: true, whitespace: true, message: '请输入密钥名称' }]}>
          <Input maxLength={64} placeholder="例如 订单服务" />
        </Form.Item>
        <Form.Item name="appids" label="可访问的微信账号" rules={[{ required: true, type: 'array', min: 1, message: '请至少选择一个微信账号' }]}
          extra={options.length ? '持有密钥的服务可获取所选账号的微信令牌，调用该账号已授权的微信接口。' : '暂无可选账号。请先添加微信账号或重新授权。'}>
          <Select mode="multiple" options={options} allowClear showSearch={{ optionFilterProp: 'label' }} placeholder="按名称或 AppID 搜索，可多选" />
        </Form.Item>
        <Form.Item name="allow_code2session" label="允许小程序登录换码" valuePropName="checked"
          extra="业务后台可用所选小程序的登录码换取 OpenID、session_key 和微信返回的 UnionID。请勿将会话密钥下发至客户端。">
          <Switch aria-label="允许小程序登录换码" />
        </Form.Item>
        <Form.Item name="allow_unionid" label="允许查询 UnionID" valuePropName="checked"
          extra="仅适用于所选微信账号。开启后，持有密钥的服务可按 AppID 和 OpenID 查询单个用户的 UnionID。">
          <Switch />
        </Form.Item>
        <p className="subtle">代发仅限所选账号。关闭代发不影响获取微信令牌。服务号跳转小程序时，密钥也须包含目标小程序。</p>
        {channels.map(([key, name]) => <Form.Item key={key} name={key} label={'允许代发' + name} valuePropName="checked" layout="horizontal">
          <Switch aria-label={'允许代发' + name} />
        </Form.Item>)}
        <Form.Item name="permanent" label="有效期">
          <Radio.Group options={[{ label: '指定过期时间', value: false }, { label: '永不过期', value: true }]} />
        </Form.Item>
        <Form.Item noStyle shouldUpdate={(before, after) => before.permanent !== after.permanent}>
          {({ getFieldValue }) => !getFieldValue('permanent') && <Form.Item name="expires" label="过期时间（本地时间）" rules={[
            { required: true, message: '请选择过期时间' },
            { validator: async (_, value) => { if (value && Date.parse(value) <= Date.now()) throw new Error('过期时间须晚于当前时间') } },
          ]}><Input type="datetime-local" step={1} /></Form.Item>}
        </Form.Item>
      </>}
      <div aria-live="polite" style={{ minHeight: 24 }}><Typography.Text type="danger">{error}</Typography.Text></div>
    </Form>
  </Modal>
}

export function AccessKeys({ tid, accounts }: { tid: string; accounts: WeChatAccount[] }) {
  const { publicURL, integrationOrigin } = useBrand()
  const address = <Space>服务商接口地址{integrationOrigin
    ? <Typography.Text copyable>{integrationOrigin}</Typography.Text>
    : <Typography.Text type="secondary">暂时无法获取，请联系平台管理员。</Typography.Text>}</Space>
  const path: ApiPath = `${workspacePath(tid)}/access-keys`
  const [result, reload] = useRequest<{ policies_enabled?: false; items: KeyRow[] } | { policies_enabled: true; items: PolicyKey[] }>(path, { keepData: true })
  const [action, setAction] = useState<Action>()
  const [pair, setPair] = useState<Credentials>()
  const names = new Map(accounts.map(a => [a.appid, a.nick_name]))
  const docs = publicURL && <Button type="link" icon={<BookOutlined />} href={publicURL + '/docs/api/authorizer-access-token/'}
    target="_blank" rel="noopener noreferrer">接口文档</Button>
  function saved(credentials?: Credentials) {
    setAction(undefined)
    if (credentials) setPair(credentials)
    else reload()
  }
  const credentials = pair && <Modal open centered closable={false} keyboard={false} mask={{ closable: false }} title="保存访问密钥"
      footer={<Button type="primary" onClick={() => { setPair(undefined); reload() }}>我已保存</Button>}>
      <Alert showIcon type="warning" title="AccessSecret 在本地生成，只显示这一次。请立即复制到服务端的安全存储中，关闭后无法再次查看。" />
      <div style={{ marginTop: 16 }}>{address}</div>
      <p>AccessKey</p><Typography.Text code copyable>{pair.access_key}</Typography.Text>
      <p>AccessSecret</p><Typography.Text code copyable>{pair.access_secret}</Typography.Text>
    </Modal>
  if (result.status === 'success' && result.data.policies_enabled) {
    return <>
      <PolicyPage tid={tid} keys={result.data.items} accounts={accounts} refreshingKeys={result.refreshing} reloadKeys={reload}
        address={address} docs={docs} onSaved={saved} showingCredentials={!!pair} />
      {credentials}
    </>
  }
  return <>
    <PageHeading title="访问密钥" action={<Space>
          {docs}
          <Button onClick={reload}>刷新</Button>
          <Button type="primary" disabled={result.status !== 'success' || result.refreshing} onClick={() => setAction({ kind: 'create' })}>创建密钥</Button>
      </Space>} />
    <section className="table-panel">
      <div className="table-tools">{address}</div>
      {result.status === 'error' ? <RequestError error={result.error} retry={reload} /> :
        <Table<KeyRow> size="small" rowKey="id" loading={result.status === 'loading'} pagination={false}
          locale={{ emptyText: '还没有访问密钥。创建后，业务服务就能获取指定微信账号的令牌。' }}
          dataSource={result.status === 'success' && !result.data.policies_enabled ? result.data.items : []} columns={[
            { title: '序号', width: 56, render: (_, __, index) => index + 1 },
            { title: '名称', dataIndex: 'name' },
            { title: 'AccessKey', dataIndex: 'access_key', render: value => <Typography.Text copyable>{value}</Typography.Text> },
            { title: '微信账号', render: (_, row) => row.appids.length ? row.appids.map(id =>
              <div key={id}>{names.get(id) && names.get(id) + ' · '}<Typography.Text copyable>{id}</Typography.Text></div>) : '无可访问账号' },
            { title: '小程序登录换码', render: (_, row) => row.allow_code2session ? '已开启' : '已关闭' },
            { title: '允许查询 UnionID', render: (_, row) => row.allow_unionid ? '已开启' : '已关闭' },
            { title: '允许代发', render: (_, row) => channels.filter(([key]) => row[key]).map(([, name]) => name).join('、') || '无' },
            { title: '过期时间', render: (_, row) => row.expires_at ? new Date(row.expires_at).toLocaleString('zh-CN') : '永不过期' },
            { title: '状态', render: (_, row) => row.revoked_at ? <Tag>已吊销</Tag> :
              row.expires_at && Date.parse(row.expires_at) <= Date.now() ? <Tag color="warning">已过期</Tag> : <Tag color="success">有效</Tag> },
            { title: '操作', width: 130, render: (_, row) => !row.revoked_at && <Space>
              <Button size="small" type="link" onClick={() => setAction({ kind: 'edit', row })}>编辑</Button>
              <Button size="small" type="link" danger onClick={() => setAction({ kind: 'revoke', row })}>吊销</Button>
            </Space> },
          ]} />}
    </section>
    {action && <KeyDialog action={action} path={path} accounts={accounts} close={() => setAction(undefined)}
      saved={saved} />}
    {credentials}
  </>
}
