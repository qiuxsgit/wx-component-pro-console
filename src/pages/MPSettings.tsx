import { useState } from 'react'
import { Alert, Button, Descriptions, Form, Input, Select, Switch, Table } from 'antd'
import { focusFormError } from '../lib/accountForms'
import { api, type ApiPath } from '../lib/api'
import { useRequest } from '../lib/useRequest'
import { ActionModal, ReadState } from './MPForms'

const domains = [
  ['requestdomain', '请求域名'], ['wsrequestdomain', 'WebSocket 域名'],
  ['uploaddomain', '上传域名'], ['downloaddomain', '下载域名'],
] as const
type DomainKey = typeof domains[number][0]
type DomainSet = Record<DomainKey, string[]>
type DomainView = { configured: DomainSet | null; effective: DomainSet | null }
type DomainAction = 'add' | 'delete' | 'set'
const actionText = { add: '新增域名', delete: '删除域名', set: '覆盖域名' }

function DomainPanel({ path, canEdit }: { path: ApiPath; canEdit: boolean }) {
  const [result, reload] = useRequest<DomainView>(path)
  const [editing, setEditing] = useState(false)
  const [action, setAction] = useState<DomainAction>('add')
  const [values, setValues] = useState<Partial<Record<DomainKey, string>>>({})
  const data = result.status === 'success' ? result.data : undefined
  function choose(next: DomainAction) {
    setAction(next)
    setValues(next === 'set' ? Object.fromEntries(domains.map(([key]) => [key, data?.configured?.[key].join('\n')])) : {})
  }
  async function save() {
    const lists = Object.fromEntries(domains.map(([key]) => [key, (values[key] ?? '').split(/\s+/).filter(Boolean)]))
    if (action !== 'set' && Object.values(lists).every(items => !items.length)) throw Error('请至少填写一个域名。')
    await api(path, { method: 'POST', body: { action, ...lists } })
    reload()
  }
  return <section className="panel"><h2>服务器域名</h2>
    {!data ? <ReadState error={result.status === 'error' && result.error} retry={reload} /> : <>
      <p>发布新版后，微信生效域名可能随已配置域名更新。</p>
      <Table size="small" pagination={false} rowKey="key" dataSource={domains.map(([key, label]) => ({ key, label }))}
        columns={[{ title: '类型', dataIndex: 'label' }, ...(['configured', 'effective'] as const).map((field, i) => ({
          title: ['已配置', '微信已生效'][i], key: field, render: (_: unknown, row: { key: DomainKey }) =>
            data[field]?.[row.key]?.length
              ? data[field]?.[row.key].map(value => <div key={value}>{value}</div>) : '暂无域名',
        }))]} />
      {canEdit && <Button onClick={() => { choose('add'); setEditing(true) }} style={{ marginTop: 12 }}>编辑域名</Button>}
    </>}
    {editing && <ActionModal title={actionText[action]} danger={action !== 'add'} close={() => setEditing(false)} run={save}>
      <Form layout="vertical"><Form.Item label="变更方式" htmlFor="domain-action"><Select id="domain-action" value={action} onChange={choose}
        options={Object.entries(actionText).map(([value, label]) => ({ value, label }))} /></Form.Item>
        {domains.map(([key, label]) => <Form.Item key={key} label={label} htmlFor={key}><Input.TextArea id={key} rows={2}
          value={values[key] ?? ''} placeholder="每行一个完整域名" onChange={e => setValues({ ...values, [key]: e.target.value })} /></Form.Item>)}
      </Form>
      {action !== 'add' && <Alert type="warning" title={action === 'set'
        ? '将整组替换四类域名，空白的类别会被清空。请确认完整列表。' : '确认后将移除填写的域名。'} />}
    </ActionModal>}
  </section>
}

const ownerFields = [
  ['contact_email', '联系邮箱'], ['contact_phone', '联系电话'], ['contact_qq', '联系 QQ'],
  ['contact_weixin', '联系微信'], ['notice_method', '通知方式'], ['store_expire_timestamp', '保存期限'],
  ['ext_file_media_id', '资料文件 ID'],
] as const
type Owner = Record<typeof ownerFields[number][0], string>
type Item = { privacy_key: string; privacy_text: string; privacy_label?: string }
type Privacy = { owner_setting: Owner; setting_list: Item[]; privacy_list: string[] }

function PrivacyPanel({ path, canEdit }: { path: ApiPath; canEdit: boolean }) {
  const [result, reload] = useRequest<Privacy>(path)
  const [form] = Form.useForm<Owner>()
  const [owner, setOwner] = useState<Owner>()
  const [replace, setReplace] = useState(false)
  const [items, setItems] = useState<Item[]>([])
  const data = result.status === 'success' ? result.data : undefined
  async function save(): Promise<void | false> {
    const values = await form.validateFields().catch(() => {
      focusFormError(form, ['store_expire_timestamp'])
      return null
    })
    if (!values) return false
    if (replace && items.some(item => !item.privacy_key.trim() || !item.privacy_text.trim())) throw Error('请填写每条隐私条目的键和用途说明。')
    await api(path, { method: 'POST', body: {
      owner_setting: { ...values, store_expire_timestamp: values.store_expire_timestamp.trim() },
      setting_list: replace ? items.map(({privacy_key, privacy_text}) => ({privacy_key, privacy_text})) : null,
    } })
    reload()
  }
  return <section className="panel"><h2>用户隐私保护指引</h2>
    {!data ? <ReadState error={result.status === 'error' && result.error} retry={reload} /> : <>
      <Descriptions size="small" column={2} items={ownerFields.map(([key, label]) => ({ key, label, children: data.owner_setting[key] || '未填写' }))} />
      <p>微信隐私接口：{data.privacy_list.join('、') || '暂无'}</p>
      <Table size="small" rowKey="privacy_key" pagination={false} dataSource={data.setting_list}
        columns={[{ title: '隐私条目', render: (_, item) => item.privacy_label || item.privacy_key }, { title: '用途说明', dataIndex: 'privacy_text' }]} />
      {canEdit && <Button style={{ marginTop: 12 }} onClick={() => {
        setOwner({ ...data.owner_setting }); setItems(data.setting_list); setReplace(false)
      }}>编辑隐私指引</Button>}
    </>}
    {owner && <ActionModal title="保存隐私指引" run={save} close={() => setOwner(undefined)} danger={replace}>
      <Form form={form} layout="vertical" initialValues={owner} clearOnDestroy>
        {ownerFields.map(([key, label]) => key === 'store_expire_timestamp' ? (
          <Form.Item key={key} name={key} label="保存期限（选填）" rules={[{
            transform: (value: string) => value.trim(),
            pattern: /^[1-9]\d*天$/,
            message: '请输入保存天数，例如 30天，或留空。',
          }]}>
            <Input placeholder="例如 30天" />
          </Form.Item>
        ) : (
          <Form.Item key={key} name={key} label={label}><Input /></Form.Item>
        ))}
      <Form.Item label="覆盖现有隐私条目" htmlFor="replace-items"><Switch id="replace-items" checked={replace} onChange={setReplace} /></Form.Item>
      {replace && <><Alert type="warning" title="保存后将整组替换微信隐私条目，请核对全部内容。" />
        {items.map((item, i) => <div key={i} style={{ marginBlock: 10 }}>
          <Input aria-label={`第 ${i + 1} 条隐私键`} placeholder="隐私条目键" value={item.privacy_key}
            onChange={e => setItems(items.map((old, n) => n === i ? { ...old, privacy_key: e.target.value } : old))} />
          <Input aria-label={`第 ${i + 1} 条用途说明`} placeholder="用途说明" value={item.privacy_text}
            onChange={e => setItems(items.map((old, n) => n === i ? { ...old, privacy_text: e.target.value } : old))} />
          <Button type="link" danger onClick={() => setItems(items.filter((_, n) => n !== i))}>移除此条</Button>
        </div>)}
        <Button onClick={() => setItems([...items, { privacy_key: '', privacy_text: '' }])}>添加条目</Button></>}
      </Form>
    </ActionModal>}
  </section>
}

export function MPSettings({ path, permissions }: { path: ApiPath; permissions: string[] }) {
  return <><DomainPanel path={`${path}/domain`} canEdit={permissions.includes('mp.domain')} />
    <PrivacyPanel path={`${path}/privacy`} canEdit={permissions.includes('mp.privacy')} /></>
}
