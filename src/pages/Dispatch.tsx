import { useState } from 'react'
import { Alert, Button, Descriptions, Form, Input, Modal, Space, Switch, Typography } from 'antd'
import { api, type ApiPath } from '../lib/api'
import { useRequest } from '../lib/useRequest'
import { ActionModal, ReadState } from './MPForms'

interface Endpoint { url: string; enabled: boolean; updated_at: string; secret_masked: string }
type Action = 'edit' | 'rotate' | 'delete'
const titles = { edit: '保存接收地址', rotate: '重置签名密钥', delete: '删除转发配置' }

export function Dispatch({ path }: { path: ApiPath }) {
  const endpoint: ApiPath = `${path}/endpoint`
  const [result, retry] = useRequest<Endpoint | null>(endpoint)
  const [action, setAction] = useState<Action>()
  const [secret, setSecret] = useState('')
  const [url, setURL] = useState('')
  const [enabled, setEnabled] = useState(true)
  const data = result.status === 'success' ? result.data : null
  async function save() {
    if (action === 'delete') await api(endpoint, { method: 'DELETE' })
    else {
      if (action === 'edit' && !/^https?:\/\/[^\s]+$/i.test(url.trim())) throw Error('请输入完整的公网 HTTP 或 HTTPS 接收地址。')
      const response = action === 'rotate'
        ? await api<{ secret: string }>(`${endpoint}/secret`, { method: 'POST' })
        : await api<{ secret?: string }>(endpoint, { method: 'PUT', body: { url: url.trim(), enabled } })
      if (response.secret) setSecret(response.secret)
    }
    retry()
  }
  return <section className="panel"><h2>事件转发</h2>
    {result.status !== 'success' ? <ReadState error={result.status === 'error' && result.error} retry={retry} /> : <>
      {data ? <Descriptions column={1} size="small" items={[
        { key: 'status', label: '状态', children: data.enabled ? '已启用' : '已停用' },
        { key: 'url', label: '接收地址', children: data.url },
        { key: 'secret', label: '签名密钥', children: data.secret_masked },
        { key: 'time', label: '更新时间', children: new Date(data.updated_at).toLocaleString() },
      ]} /> : <p>还没有配置接收地址。</p>}
      <Space style={{ marginTop: 16 }}><Button type="primary" onClick={() => {
        setURL(data?.url ?? ''); setEnabled(data?.enabled ?? true); setAction('edit')
      }}>{data ? '编辑转发配置' : '配置接收地址'}</Button>
      {data && <><Button onClick={() => setAction('rotate')}>重置签名密钥</Button>
        <Button danger onClick={() => setAction('delete')}>删除转发配置</Button></>}</Space>
    </>}
    {action && <ActionModal title={titles[action]} close={() => setAction(undefined)} run={save}
      danger={action !== 'edit' || (data?.enabled && !enabled)}>
      {action === 'edit' ? <Form layout="vertical">
        <Form.Item label="公网接收地址" htmlFor="dispatch-url" extra="推荐使用 HTTPS。"><Input id="dispatch-url" value={url} onChange={e => setURL(e.target.value)} placeholder="https://example.com/wechat" /></Form.Item>
        <Form.Item label="启用事件转发" htmlFor="dispatch-enabled"><Switch id="dispatch-enabled" checked={enabled} onChange={setEnabled} /></Form.Item>
        {data?.enabled && !enabled && <Alert type="warning" title="保存后，此账号将暂停向下游转发事件。" />}
      </Form> : <p>{action === 'rotate' ? '旧密钥将立即失效。请将新密钥同步到接收事件的服务。' : '此账号将停止转发事件，接收地址和签名密钥将被删除。'}</p>}
    </ActionModal>}
    {secret && <Modal open centered title="保存签名密钥" closable={false} mask={{ closable: false }} keyboard={false}
      footer={<Button type="primary" onClick={() => setSecret('')}>我已保存</Button>}>
      <p>密钥仅在此处显示一次。请保存并更新到接收事件的服务。</p>
      <Typography.Text code copyable>{secret}</Typography.Text>
    </Modal>}
  </section>
}
