import { useRef, useState } from 'react'
import { HolderOutlined, PlusOutlined, ReloadOutlined } from '@ant-design/icons'
import { Alert, Button, Empty, Flex, Form, Input, Modal, Select, Space, Switch, Table, Typography } from 'antd'
import { Link } from 'react-router-dom'
import { api, errorText, type ApiPath } from '../lib/api'
import { focusFormError } from '../lib/accountForms'
import { authorizerPath, type WeChatAccount, type WorkspaceDetail } from '../lib/model'
import { useRequest } from '../lib/useRequest'
import { Loading, RequestError } from '../ui'
import { ContentPicker } from './officialMenu/ActionFields'

const events = { subscribe: '关注公众号', click: '点击菜单', scan: '已关注用户扫码', image: '收到图片', voice: '收到语音', video: '收到视频', location: '收到位置', link: '收到链接' }
const triggers = { exact: '完全匹配', contains: '包含关键词', prefix: '以关键词开头', ...events }
const replies = { text: '文字', image: '图片', voice: '语音', video: '视频', news: '图文链接' }
const options = (values: Record<string, string>) => Object.entries(values).map(([value, label]) => ({ value, label }))
type Rule = {
  name: string
  enabled: boolean
  trigger: keyof typeof triggers
  keywords?: string[]
  reply: { type: keyof typeof replies; content?: string; media_id?: string; title?: string; description?: string; url?: string; pic_url?: string }
}
type Config = { version: number; enabled: boolean; rules: Rule[] }
const summary = (b: Rule['reply']) => b.content ?? b.title ?? b.media_id
const eventField = (kind: string) => kind === 'click' ? '菜单事件 Key' : kind === 'scan' ? '二维码场景值' : ''
const required = [{ required: true, whitespace: true, message: '请填写此项' }]
const linkRule = { pattern: /^https?:\/\/[^\s/]+/i, message: '请填写 HTTP 或 HTTPS 地址' }

function RuleDialog({ rule, tenant, appid, busy, error, close, save }: {
  rule?: Rule; tenant: string; appid: string; busy: boolean; error: string; close: () => void; save: (rule: Rule) => void
}) {
  const [form] = Form.useForm<Rule>()
  const [picker, setPicker] = useState(false)
  const trigger = Form.useWatch('trigger', form) ?? rule?.trigger ?? 'exact'
  const type = Form.useWatch(['reply', 'type'], form) ?? rule?.reply.type ?? 'text'
  const event = eventField(trigger)
  const text = !(trigger in events)
  return <Modal open centered title={rule ? '编辑规则' : '新建规则'} width={560} onCancel={() => !busy && close()}
    onOk={form.submit} confirmLoading={busy} okText="保存规则" cancelText="取消" mask={{ closable: false }}>
    <Form layout="vertical" form={form} disabled={busy} initialValues={rule ?? { enabled: true, trigger: 'exact', reply: { type: 'text' } }}
      onFinish={save} onFinishFailed={({ errorFields }) => focusFormError(form, errorFields[0].name)}>
      <Flex gap={20}>
        <Form.Item style={{ flex: 1 }} label="规则名称" name="name" rules={required}><Input maxLength={40} placeholder="例如 营业时间" /></Form.Item>
        <Form.Item label="启用" name="enabled" valuePropName="checked"><Switch /></Form.Item>
      </Flex>
      <Form.Item name="trigger" label="触发条件"><Select options={options(triggers)} /></Form.Item>
      {(text || event) && <Form.Item label={event || '关键词'} name="keywords"
        extra={text ? '任一关键词匹配即可。忽略消息首尾空格和英文大小写。' : '与微信事件值完全一致，区分大小写。'}
        rules={[{ type: 'array', required: true, min: 1, message: '请至少添加一项' },
          { validator: (_, values: string[] = []) => values.some(v => !v.trim() || [...v.trim()].length > 128) ? Promise.reject('每项需填写 1 至 128 字') : Promise.resolve() }]}>
        <Select mode="tags" maxCount={20} tokenSeparators={['，', ',', '\n']} placeholder="输入后按回车添加，最多 20 项" open={false} />
      </Form.Item>}
      <Form.Item name={['reply', 'type']} label="回复类型"><Select options={options(replies)}
        onChange={() => form.setFieldValue(['reply', 'media_id'], undefined)} /></Form.Item>
      {type === 'text' ? <Form.Item label="回复内容" name={['reply', 'content']} rules={[...required,
        { validator: (_, v) => new TextEncoder().encode(v).length > 2048 ? Promise.reject('回复不能超过 2048 字节') : Promise.resolve() }]}>
        <Input.TextArea rows={4} placeholder="输入要发送给用户的文字" count={{ max: 2048, strategy: s => new TextEncoder().encode(s).length, show: ({ count }) => count + ' / 2048 字节' }} />
      </Form.Item> : type === 'news' ? <>
        <Form.Item label="标题" name={['reply', 'title']} rules={required}><Input maxLength={64} /></Form.Item>
        <Form.Item label="跳转链接" name={['reply', 'url']} rules={[...required, linkRule]}><Input maxLength={2048} placeholder="https://" /></Form.Item>
        <Form.Item label="封面地址" name={['reply', 'pic_url']} rules={[linkRule]}><Input maxLength={2048} placeholder="https://" /></Form.Item>
        <Form.Item label="摘要" name={['reply', 'description']}><Input.TextArea rows={2} maxLength={256} /></Form.Item>
      </> : <>
        <Form.Item label={replies[type]} name={['reply', 'media_id']} rules={required}
          extra={<Button type="link" size="small" onClick={() => setPicker(true)}>从本账号选择永久素材</Button>}>
          <Input maxLength={256} placeholder="填写永久素材 media_id 或从素材库选择" />
        </Form.Item>
        {picker && <ContentPicker tenant={tenant} appid={appid} media fixedKind={type} close={() => setPicker(false)}
          choose={id => { form.setFieldValue(['reply', 'media_id'], id); setPicker(false) }} />}
      </>}
    </Form>
    <Feedback error={error} />
  </Modal>
}

function Feedback({ error }: { error: string }) {
  return <div role="alert" style={{ minHeight: 22 }}><Typography.Text type="danger">{error}</Typography.Text></div>
}

function MatchDialog({ path, config, close }: { path: ApiPath; config: Config; close: () => void }) {
  const [kind, setKind] = useState('text')
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [index, setIndex] = useState<number>()
  const field = kind === 'text' ? '用户消息' : eventField(kind)
  const rule = index === undefined ? undefined : config.rules[index]
  async function test() {
    setBusy(true)
    setError('')
    setIndex(undefined)
    try {
      const result = await api<{ index: number }>(`${path}/match`, { method: 'POST', body: { kind, value, version: config.version } })
      setIndex(result.index)
    } catch (cause) { setError(errorText(cause)) } finally { setBusy(false) }
  }
  return <Modal centered open title="测试匹配" onCancel={close} onOk={test} okText="测试" cancelText="关闭"
    confirmLoading={busy} okButtonProps={{ disabled: !!field && !value.trim() }}>
    <Form layout="vertical" disabled={busy}>
      <Form.Item label="模拟消息" extra="仅测试当前规则，不发送消息，也不触发事件转发。">
        <Select value={kind} options={options({ text: '收到文字', ...events })} onChange={k => { setKind(k); setValue(''); setIndex(undefined) }} />
      </Form.Item>
      {field && <Form.Item label={field}><Input value={value} onChange={e => { setValue(e.target.value); setIndex(undefined) }} /></Form.Item>}
    </Form>
    <div aria-live="polite" style={{ minHeight: 70 }}>
      {index !== undefined && (rule ? <Alert type="success" showIcon title={`命中第 ${index + 1} 条 · ${rule.name}`}
        description={<div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{replies[rule.reply.type]} · {summary(rule.reply)}{rule.reply.url && <div>{rule.reply.url}</div>}</div>} /> :
        <Alert type="info" showIcon title={config.enabled ? '未命中规则' : '自动回复已关闭'} description="将按事件转发配置处理。没有启用接收地址时，不发送回复。" />)}
      <Feedback error={error} />
    </div>
  </Modal>
}

export function AutoReply({ workspace, account }: { workspace: WorkspaceDetail; account: WeChatAccount }) {
  const base = authorizerPath(workspace.tenant_id, account.appid)
  const path = `${base}/auto-reply` as const
  const manage = workspace.role === 'owner' || workspace.permissions.includes('oa.reply.manage')
  const dispatch = workspace.role === 'owner' || workspace.permissions.includes('dispatch.manage')
  const [state, reload] = useRequest<Config>(path)
  const [endpoint] = useRequest<{ enabled: boolean } | null>(dispatch ? `${base}/endpoint` : null)
  const [saved, setSaved] = useState<Config>()
  const [dialog, setDialog] = useState<{ type: 'edit' | 'delete'; index: number } | { type: 'match' }>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const drag = useRef<number>(null)
  if (state.status === 'loading') return <Loading />
  if (state.status === 'error') return <RequestError error={state.error} retry={reload} />
  const cfg = saved ?? state.data
  const rules = cfg.rules
  function close() { setDialog(undefined); setError('') }
  async function save(body: Config) {
    if (busy) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      setSaved(await api<Config>(path, { method: 'PUT', body }))
      setNotice('已保存')
      close()
    } catch (cause) { setError(errorText(cause)) } finally { setBusy(false) }
  }
  function change(index: number, rule?: Rule) {
    const next = [...rules]
    if (rule) next[index] = rule
    else next.splice(index, 1)
    void save({ ...cfg, rules: next })
  }
  function move(from: number, to: number) {
    if (from === to || !rules[to]) return
    const next = [...rules]
    next.splice(to, 0, ...next.splice(from, 1))
    void save({ ...cfg, rules: next })
  }
  const inactive = dispatch && endpoint.status === 'success' && !endpoint.data?.enabled
  return <section className="panel">
    <Flex align="center" justify="space-between" gap={12}>
      <Space>
        <h2>自动回复</h2>
        <Switch aria-label="自动回复总开关" checked={cfg.enabled} checkedChildren="已开启" unCheckedChildren="已关闭"
          disabled={!manage || busy} onChange={enabled => void save({ ...cfg, enabled })} />
        <Typography.Text type="secondary">{rules.filter(r => r.enabled).length} / {rules.length} 条启用</Typography.Text>
      </Space>
      <Space>
        <Typography.Text type="secondary" role="status">{busy ? '保存中…' : notice}</Typography.Text>
        <Button icon={<ReloadOutlined />} title="刷新规则" aria-label="刷新规则" disabled={busy}
          onClick={() => { setSaved(undefined); setError(''); setNotice(''); reload() }} />
        <Button disabled={busy} onClick={() => setDialog({ type: 'match' })}>测试匹配</Button>
        {manage && <Button type="primary" icon={<PlusOutlined />} disabled={busy || rules.length >= 100}
          onClick={() => { setError(''); setDialog({ type: 'edit', index: rules.length }) }}>新建规则</Button>}
      </Space>
    </Flex>
    <p className="subtle" style={{ margin: '8px 0 14px' }}>
      {cfg.enabled ? '从上到下只回复第一条命中的规则。' : '自动回复已关闭，所有规则暂停生效。'}
      {manage && rules.length > 1 && '拖动序号旁的手柄调整顺序。'}
      {inactive ? <Typography.Text type="warning">事件转发未启用，未命中时不会回复。</Typography.Text> : '未命中时按事件转发配置处理。'}
      {dispatch && <Link to={`${base}/dispatch`}>设置事件转发</Link>}
    </p>
    {account.auth_status !== 1 && <Alert showIcon type="warning" title="微信授权已失效，请重新授权后接收消息。" />}
    <Table size="small" tableLayout="fixed" pagination={false} rowKey="index" dataSource={rules.map((rule, index) => ({ ...rule, index }))}
      locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有自动回复规则" /> }}
      onRow={({ index }) => ({
        onDragOver: e => { if (drag.current !== null) e.preventDefault() },
        onDrop: e => {
          if (drag.current === null) return
          e.preventDefault()
          move(drag.current, index)
          drag.current = null
        },
      })}
      columns={[
        { title: '序号', width: 80, render: (_, r) => <Space>{manage && rules.length > 1 &&
          <Button type="text" size="small" icon={<HolderOutlined />} draggable={!busy} disabled={busy} style={{ cursor: 'grab' }}
            aria-label={`调整${r.name}优先级`} title="拖动排序，或按 Alt 和上下方向键"
            onDragStart={e => { drag.current = r.index; e.dataTransfer.setData('text/plain', String(r.index)) }}
            onDragEnd={() => { drag.current = null }} onKeyDown={e => {
              if (!e.altKey || !['ArrowUp', 'ArrowDown'].includes(e.key)) return
              e.preventDefault()
              move(r.index, r.index + (e.key === 'ArrowUp' ? -1 : 1))
            }} />}{r.index + 1}</Space> },
        { title: '规则名称', dataIndex: 'name', ellipsis: true },
        { title: '触发条件', ellipsis: true, render: (_, r) => [triggers[r.trigger], r.keywords?.join('、')].filter(Boolean).join(' · ') },
        { title: '回复内容', ellipsis: true, render: (_, r) => replies[r.reply.type] + ' · ' + summary(r.reply) },
        { title: '状态', width: 90, render: (_, r) => <Switch aria-label={r.name} checkedChildren="启用" unCheckedChildren="停用"
          checked={r.enabled} disabled={!manage || busy} onChange={enabled => change(r.index, { ...rules[r.index], enabled })} /> },
        { title: '操作', width: manage ? 125 : 80, align: 'right', render: (_, r) => manage ? <Space>
          <Button size="small" type="link" disabled={busy} onClick={() => { setError(''); setDialog({ type: 'edit', index: r.index }) }}>编辑</Button>
          <Button size="small" danger type="link" disabled={busy} onClick={() => { setError(''); setDialog({ type: 'delete', index: r.index }) }}>删除</Button>
        </Space> : '只读' },
      ]} />
    <Feedback error={dialog ? '' : error} />
    {dialog?.type === 'edit' && <RuleDialog rule={rules[dialog.index]} tenant={workspace.tenant_id} appid={account.appid}
      save={rule => change(dialog.index, rule)} busy={busy} close={close} error={error} />}
    {dialog?.type === 'delete' && <Modal centered open title="删除规则" okText="删除" cancelText="取消" okButtonProps={{ danger: true }}
      confirmLoading={busy} onOk={() => change(dialog.index)} onCancel={() => !busy && close()}>
      删除「{rules[dialog.index].name}」后，后续消息将继续匹配其他规则。此操作无法撤销。
      <Feedback error={error} />
    </Modal>}
    {dialog?.type === 'match' && <MatchDialog path={path} config={cfg} close={close} />}
  </section>
}
