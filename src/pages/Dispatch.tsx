import { useState } from 'react'
import { Alert, Button, Empty, Form, Input, Modal, Switch, Tag, Typography } from 'antd'
import { api, type ApiPath } from '../lib/api'
import { useRequest } from '../lib/useRequest'
import { PanelHeading } from '../ui'
import { ActionModal, ReadState } from './MPForms'

interface Endpoint { url: string; enabled: boolean; updated_at: string; secret_masked: string }
type Action = 'edit' | 'rotate' | 'delete'
const titles = { rotate: '重置签名密钥', delete: '删除转发配置' }

export function Dispatch({ path }: { path: ApiPath }) {
  const endpoint: ApiPath = `${path}/endpoint`
  const [result, retry] = useRequest<Endpoint | null>(endpoint)
  const [action, setAction] = useState<Action>()
  const [secret, setSecret] = useState('')
  const [url, setURL] = useState('')
  const [enabled, setEnabled] = useState(true)
  const [notice, setNotice] = useState('')
  const data = result.status === 'success' ? result.data : null

  function edit() {
    setURL(data?.url ?? '')
    setEnabled(data?.enabled ?? true)
    setAction('edit')
  }

  async function save() {
    if (action === 'delete') await api(endpoint, { method: 'DELETE' })
    else {
      if (action === 'edit' && !/^https?:\/\/[^\s]+$/i.test(url.trim())) throw Error('请输入完整的公网 HTTP 或 HTTPS 接收地址。')
      const response = action === 'rotate'
        ? await api<{ secret: string }>(`${endpoint}/secret`, { method: 'POST' })
        : await api<{ secret?: string }>(endpoint, { method: 'PUT', body: { url: url.trim(), enabled } })
      if (response.secret) setSecret(response.secret)
    }
    setNotice(action === 'delete' ? '转发配置已删除。' : action === 'rotate' ? '签名密钥已重置。' : '转发配置已保存。')
    retry()
  }
  return <>
    <section className="panel">
      <PanelHeading title={data ? '接收配置' : '事件转发'} action={data && <Button type="primary" onClick={edit}>编辑转发配置</Button>} />
      {result.status !== 'success' ? <ReadState error={result.status === 'error' && result.error} retry={retry} /> : data ?
        <dl className="account-detail-fields">
          <div><dt>转发状态</dt><dd><Tag color={data.enabled ? 'success' : 'default'}>{data.enabled ? '已启用' : '已停用'}</Tag></dd></div>
          <div><dt>接收地址</dt><dd className="account-detail-mono">{data.url}</dd></div>
          <div><dt>更新时间</dt><dd className="account-detail-mono">{new Date(data.updated_at).toLocaleString('zh-CN')}</dd></div>
        </dl> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={<>
          <h3>还没有配置事件转发</h3><p className="subtle">添加公网接收地址后，可将此账号收到的微信事件转发给你的服务。</p>
        </>}><Button type="primary" onClick={edit}>配置接收地址</Button></Empty>}
      <p className="account-action-feedback" role="status">{notice}</p>
    </section>
    {data && <section className="panel">
      <PanelHeading title="签名密钥" />
      <div className="action-row"><div><h3>当前签名密钥</h3><p className="subtle">
        <span className="account-detail-mono">{data.secret_masked}</span> · 用于在接收端验证转发请求。</p></div>
        <Button onClick={() => setAction('rotate')}>重置签名密钥</Button></div>
      <div className="action-row"><div><h3>删除转发配置</h3><p className="subtle">接收地址和签名密钥都会移除，事件将停止转发。</p></div>
        <Button danger onClick={() => setAction('delete')}>删除转发配置</Button></div>
    </section>}
    {action && <ActionModal title={action === 'edit' ? data ? '编辑转发配置' : '配置接收地址' : titles[action]}
      okText={action === 'edit' ? '保存转发配置' : titles[action]} close={() => setAction(undefined)} run={save}
      danger={action !== 'edit' || (data?.enabled && !enabled)}>
      {action === 'edit' ? <Form layout="vertical">
        <Form.Item label="公网接收地址" htmlFor="dispatch-url" extra="推荐使用 HTTPS。"><Input id="dispatch-url" value={url} onChange={e => setURL(e.target.value)} placeholder="https://example.com/wechat" /></Form.Item>
        <Form.Item label="启用事件转发" htmlFor="dispatch-enabled"><Switch id="dispatch-enabled" checked={enabled} onChange={setEnabled} /></Form.Item>
        {data?.enabled && !enabled && <Alert type="warning" title="保存后，此账号将暂停向下游转发事件。" />}
      </Form> : <p>{action === 'rotate' ? '旧密钥将立即失效。请将新密钥同步到接收事件的服务。' : '此账号将停止转发事件，接收地址和签名密钥将被删除。'}</p>}
    </ActionModal>}
    {secret && !action && <Modal open centered title="保存签名密钥" closable={false} mask={{ closable: false }} keyboard={false}
      footer={<Button type="primary" onClick={() => setSecret('')}>我已保存</Button>}>
      <p>密钥仅在此处显示一次。请保存并更新到接收事件的服务。</p>
      <Typography.Text code copyable>{secret}</Typography.Text>
    </Modal>}
  </>
}
