import { useState } from 'react'
import { Alert, Button, Form, Input, Modal, Radio, Select, Space, Table, Tag, Typography } from 'antd'
import { createAccessKey, type Credentials } from '../lib/accessKeys'
import { focusFormError } from '../lib/accountForms'
import { api, errorText, type ApiPath } from '../lib/api'
import { workspacePath, type WeChatAccount } from '../lib/model'
import { useRequest } from '../lib/useRequest'
import { RequestError } from '../ui'

type KeyRow = {
  id: string
  name: string
  access_key: string
  appids: string[]
  expires_at: string | null
  revoked_at: string | null
  version: number
}
type Action = { kind: 'create' } | { kind: 'edit' | 'revoke'; row: KeyRow }
type Fields = { name: string; appids: string[]; permanent: boolean; expires?: string }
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
        const body = { name: values.name.trim(), appids: values.appids, version: row?.version,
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
  return <Modal centered open title={titles[action.kind]} onCancel={() => !busy && close()} onOk={() => form.submit()}
    okText={revoke ? '吊销密钥' : row ? '保存' : '创建密钥'} cancelText="取消" confirmLoading={busy}
    okButtonProps={{ danger: revoke, disabled: !revoke && !options.length }}>
    <Form form={form} layout="vertical" onFinish={save} disabled={busy} onFinishFailed={({ errorFields }) => focusFormError(form, errorFields[0].name)}
      initialValues={{ name: row?.name, appids: row?.appids, permanent: row?.expires_at === null, expires: row?.expires_at && localTime(row.expires_at) }}>
      {revoke ? <p>吊销「{row?.name}」后，使用此密钥的服务将无法再获取令牌。已获取的微信令牌可能在到期前继续有效。此操作无法撤销。</p> : <>
        <Form.Item name="name" label="密钥名称" rules={[{ required: true, whitespace: true, message: '请输入密钥名称' }]}>
          <Input maxLength={64} placeholder="例如 订单服务" />
        </Form.Item>
        <Form.Item name="appids" label="可访问的微信账号" rules={[{ required: true, type: 'array', min: 1, message: '请至少选择一个微信账号' }]}
          extra={options.length ? '持有密钥的服务可获取所选账号的微信令牌，调用该账号已授权的微信接口。' : '暂无可选账号。请先添加微信账号或重新授权。'}>
          <Select mode="multiple" options={options} allowClear showSearch={{ optionFilterProp: 'label' }} placeholder="按名称或 AppID 搜索，可多选" />
        </Form.Item>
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
  const path: ApiPath = `${workspacePath(tid)}/access-keys`
  const [result, reload] = useRequest<{ items: KeyRow[] }>(path)
  const [action, setAction] = useState<Action>()
  const [pair, setPair] = useState<Credentials>()
  const names = new Map(accounts.map(a => [a.appid, a.nick_name]))
  return <>
    <section className="table-panel">
      <div className="table-tools">
        <Typography.Text strong>访问密钥</Typography.Text>
        <Space><Button onClick={reload}>刷新</Button><Button type="primary" onClick={() => setAction({ kind: 'create' })}>创建密钥</Button></Space>
      </div>
      {result.status === 'error' ? <RequestError error={result.error} retry={reload} /> :
        <Table<KeyRow> size="small" rowKey="id" loading={result.status === 'loading'} pagination={false}
          locale={{ emptyText: '还没有访问密钥。创建后，业务服务就能获取指定微信账号的令牌。' }}
          dataSource={result.status === 'success' ? result.data.items : []} columns={[
            { title: '序号', width: 56, render: (_, __, index) => index + 1 },
            { title: '名称', dataIndex: 'name' },
            { title: 'AccessKey', dataIndex: 'access_key', render: value => <Typography.Text copyable>{value}</Typography.Text> },
            { title: '微信账号', render: (_, row) => row.appids.length ? row.appids.map(id =>
              <div key={id}>{names.get(id) && names.get(id) + ' · '}<Typography.Text copyable>{id}</Typography.Text></div>) : '无可访问账号' },
            { title: '过期时间', render: (_, row) => row.expires_at ? new Date(row.expires_at).toLocaleString('zh-CN') : '永不过期' },
            { title: '状态', render: (_, row) => row.revoked_at ? <Tag>已吊销</Tag> :
              row.expires_at && Date.parse(row.expires_at) <= Date.now() ? <Tag color="warning">已过期</Tag> : <Tag color="success">有效</Tag> },
            { title: '操作', width: 130, render: (_, row) => !row.revoked_at && <Space>
              <Button size="small" type="link" onClick={() => setAction({ kind: 'edit', row })}>编辑</Button>
              <Button size="small" type="link" danger onClick={() => setAction({ kind: 'revoke', row })}>吊销</Button>
            </Space> },
          ]} />}
    </section>
    <Typography.Paragraph type="secondary" style={{ marginTop: 12 }}>
      服务端通过 HTTPS 请求 <Typography.Text code copyable>POST /api/v1/integration/authorizer-access-token</Typography.Text>，
      用 AccessSecret 在本地计算 HMAC-SHA256 签名。请求头携带 X-Access-Key、X-Timestamp、X-Nonce 和 X-Signature。JSON 请求体为 <Typography.Text code>{'{"appid":"微信账号 AppID"}'}</Typography.Text>。
      <br />签名原文依次为请求方法、路径、AccessKey、秒级时间戳、随机数和原始 JSON，各段用换行符分隔。随机数使用 16 字节随机值的小写十六进制，签名用小写十六进制。请在 5 分钟内发送，每次使用新随机数。
    </Typography.Paragraph>
    {action && <KeyDialog action={action} path={path} accounts={accounts} close={() => setAction(undefined)}
      saved={credentials => { setAction(undefined); setPair(credentials); reload() }} />}
    {pair && <Modal open centered closable={false} keyboard={false} title="保存访问密钥"
      footer={<Button type="primary" onClick={() => setPair(undefined)}>我已保存</Button>}>
      <Alert showIcon type="warning" title="AccessSecret 在本地生成，只显示这一次。请立即复制到服务端的安全存储中，关闭后无法再次查看。" />
      <p>AccessKey</p><Typography.Text code copyable>{pair.access_key}</Typography.Text>
      <p>AccessSecret</p><Typography.Text code copyable>{pair.access_secret}</Typography.Text>
    </Modal>}
  </>
}
