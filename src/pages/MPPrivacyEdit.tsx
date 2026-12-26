import { useRef, useState } from 'react'
import { Alert, Button, Checkbox, Flex, Form, Input, Modal, Select, Typography } from 'antd'
import { focusFormError } from '../lib/accountForms'
import { api, errorText, type ApiPath } from '../lib/api'
import type { WeChatAccount } from '../lib/model'
import type { PrivacyResult, PrivacySetting } from './MPSettings'

type Owner = PrivacySetting['owner_setting']
type Row = { type: string; custom?: string; text: string }
type Fields = Omit<Owner, 'ext_file_media_id'> & { items: Row[] }
const custom = '__custom__'
const contacts = ['contact_email', 'contact_phone', 'contact_qq', 'contact_weixin'] as const

function privacyRows(data: PrivacySetting, labels: Map<string, string>): Row[] {
  const rows = data.setting_list.map(({ privacy_key: key, privacy_text: text }) =>
    labels.has(key) ? { type: key, text } : { type: custom, custom: key, text })
  for (const key of data.privacy_list) {
    if (!rows.some(row => row.type === key)) rows.push({ type: key, text: '' })
  }
  return rows
}

export function MPPrivacyEdit({ path, account, data, close, saved }: {
  path: ApiPath; account: WeChatAccount; data: PrivacySetting; close: () => void; saved: (result: PrivacyResult) => void
}) {
  const [form] = Form.useForm<Fields>()
  const [editingItems, setEditingItems] = useState(false)
  const [file, setFile] = useState<File>()
  const [removed, setRemoved] = useState(false)
  const [uploaded, setUploaded] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const submitting = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const invalidFile = file && (!/\.txt$/i.test(file.name) || !file.size || file.size > 100 * 1024)
  const labels = new Map(data.privacy_desc.map(item => [item.privacy_key, item.privacy_desc]))
  for (const key of data.privacy_list) {
    if (!labels.has(key)) labels.set(key, data.setting_list.find(item => item.privacy_key === key)?.privacy_label || key)
  }
  const rows = Form.useWatch('items', form)
  const options = [...labels].map(([value, label]) => ({
    value, label, disabled: data.privacy_list.includes(value) || rows?.some(row => row.type === value),
  }))
  const original = data.owner_setting.ext_file_media_id

  function selectFile(next?: File) {
    setUploaded('')
    setFile(next)
    setError('')
    if (!next && input.current) input.current.value = ''
  }

  async function submit({ items, ...fields }: Fields) {
    if (submitting.current || invalidFile) return
    const list = editingItems ? items.map(row => ({
      privacy_key: row.type === custom ? row.custom!.trim() : row.type,
      privacy_text: row.text.trim(),
    })) : null
    submitting.current = true
    setBusy(true)
    setError('')
    try {
      let mediaID = removed ? '' : original
      if (file) {
        mediaID = uploaded
        if (!mediaID) {
          const body = new FormData()
          body.set('file', file)
          const result = await api<{ ext_file_media_id: string }>(`${path}/file`, { method: 'POST', body })
          mediaID = result.ext_file_media_id
          setUploaded(mediaID)
        }
      }
      const owner = { ...fields, store_expire_timestamp: fields.store_expire_timestamp.trim(), ext_file_media_id: mediaID }
      saved(await api<PrivacyResult>(path, { method: 'POST', body: { owner_setting: owner, setting_list: list } }))
    } catch (cause) {
      setError(errorText(cause))
    } finally {
      submitting.current = false
      setBusy(false)
    }
  }

  return <Modal open centered width={800} title="编辑开发版隐私保护指引"
    styles={{ body: { maxHeight: '68vh', overflowY: 'auto', paddingInline: 4 } }}
    okText="保存隐私指引" cancelText="取消" confirmLoading={busy}
    cancelButtonProps={{ disabled: busy }} okButtonProps={{ disabled: Boolean(invalidFile) || busy }}
    onCancel={() => { if (!busy) close() }} onOk={() => form.submit()}>
    <Flex vertical gap={12}>
      <Typography.Text>{account.nick_name} · {account.appid}</Typography.Text>
      <Typography.Text type="secondary">修改开发版指引，提交审核并发布后可在现网生效。请至少填写一种联系方式。</Typography.Text>
      <Form form={form} layout="vertical" disabled={busy} initialValues={{ ...data.owner_setting, items: privacyRows(data, labels) }}
        onFinish={submit} onFinishFailed={({ errorFields }) => focusFormError(form, errorFields[0].name)}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', columnGap: 16 }}>
          <Form.Item name="contact_email" label="联系邮箱" dependencies={contacts.slice(1)}
            rules={[{ type: 'email', message: '请填写有效的邮箱' }, { validator: async () => {
              if (!contacts.some(key => form.getFieldValue(key)?.trim())) throw new Error('请至少填写一种联系方式')
            } }]}>
            <Input aria-label="联系邮箱" />
          </Form.Item>
          <Form.Item name="contact_phone" label="联系电话"><Input aria-label="联系电话" /></Form.Item>
          <Form.Item name="contact_qq" label="联系 QQ"><Input aria-label="联系 QQ" /></Form.Item>
          <Form.Item name="contact_weixin" label="联系微信"><Input aria-label="联系微信" /></Form.Item>
          <Form.Item name="notice_method" label="通知方式" rules={[{ required: true, whitespace: true, message: '请填写通知方式' }]}>
            <Input aria-label="通知方式" />
          </Form.Item>
          <Form.Item name="store_expire_timestamp" label="保存期限（选填）"
            rules={[{ transform: value => value.trim(), pattern: /^[1-9]\d*天$/, message: '请填写正整数天数，例如 30天，或留空' }]}>
            <Input aria-label="保存期限" placeholder="例如 30天" />
          </Form.Item>
        </div>
        <Form.Item label="补充文件（选填）" validateStatus={invalidFile ? 'error' : undefined}
          help={invalidFile ? '请选择非空且不超过 100 KB 的 TXT 文件。' : '仅支持 TXT 文件，最大 100 KB。'}>
          <Flex align="center" gap={8} wrap>
            <input ref={input} type="file" aria-label="补充文件" accept=".txt" disabled={busy}
              onChange={event => selectFile(event.target.files?.[0])} />
            {file ? <>
              <Button size="small" onClick={() => selectFile()}>撤销选择</Button>
              {uploaded && <span className="subtle">已上传，待保存</span>}
            </> : original && <>
              <span className="subtle">{removed ? '保存后移除现有补充文件' : '已添加补充文件'}</span>
              <Button size="small" onClick={() => setRemoved(!removed)}>{removed ? '撤销移除' : '移除补充文件'}</Button>
            </>}
          </Flex>
        </Form.Item>
        <Flex vertical gap={10}>
          <Checkbox checked={editingItems} onChange={event => setEditingItems(event.target.checked)}>编辑隐私条目</Checkbox>
          <Typography.Text type={editingItems ? 'warning' : 'secondary'}>
            {editingItems ? '保存后将替换全部隐私条目。微信检测到的信息类型必须填写用途，不能移除。' : '本次保存将保留微信开发版已有的隐私条目。'}
          </Typography.Text>
          {editingItems && <Form.List name="items">{(fields, { add, remove }) => <div>
            {fields.map(({ key, name }) => {
              const type = rows?.[name]?.type ?? form.getFieldValue(['items', name, 'type'])
              const locked = data.privacy_list.includes(type)
              const label = `第 ${name + 1} 项`
              return <Flex key={key} gap={8} align="start">
                <Form.Item name={[name, 'type']} style={{ width: 180 }} rules={[{ required: true, message: '请选择信息类型' }]}>
                  <Select aria-label={label + '信息类型'} placeholder="选择信息类型" disabled={busy || locked}
                    options={[...options, { value: custom, label: '自定义信息类型' }]} />
                </Form.Item>
                {type === custom && <Form.Item name={[name, 'custom']} style={{ width: 172 }}
                  rules={[{ required: true, whitespace: true, message: '请填写自定义名称' }, {
                    validator: async (_, value?: string) => {
                      if (value?.trim() && rows?.some((row, index) => index !== name
                        && (row.type === custom ? row.custom?.trim() : row.type) === value.trim())) {
                        throw new Error('同一信息类型只能添加一次')
                      }
                    },
                  }]}>
                  <Input aria-label={label + '自定义名称'} placeholder="自定义名称" />
                </Form.Item>}
                <Form.Item name={[name, 'text']} style={{ flex: 1 }} rules={[{ required: true, whitespace: true, message: '请填写用途说明' }]}>
                  <Input aria-label={label + '用途说明'} placeholder="用途说明" />
                </Form.Item>
                <Button aria-label={`移除第 ${name + 1} 项`} disabled={locked || busy} onClick={() => remove(name)}>移除</Button>
              </Flex>
            })}
            <Button onClick={() => add({ text: '' })}>添加条目</Button>
          </div>}</Form.List>}
        </Flex>
      </Form>
      {error && <Alert showIcon type="error" title={error} />}
    </Flex>
  </Modal>
}
