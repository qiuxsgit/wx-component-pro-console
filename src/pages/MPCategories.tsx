import { useEffect, useState } from 'react'
import { Alert, Button, Form, Image, Input, Select, Space, Table, Tag, TreeSelect, Upload } from 'antd'
import { CloudUploadOutlined, DeleteOutlined, ExportOutlined, SwapOutlined } from '@ant-design/icons'
import { api, type ApiPath } from '../lib/api'
import { useRequest } from '../lib/useRequest'
import { PanelHeading } from '../ui'
import { ActionModal, ReadState } from './MPForms'

interface Pair { first: number; first_name: string; second: number; second_name: string }
interface Category extends Pair { audit_status: number; audit_reason: string }
interface List { categories: Category[]; quota: number; limit: number; category_limit: number }
interface Option extends Pair { sensitive: boolean; remark: string; groups: { name: string; url: string }[][] }
interface AuditItem { first_class: string; second_class: string; third_class?: string; first_id: number; second_id: number; third_id?: number }
type Edit = { action: 'add'; previous?: Category } | { action: 'modify' | 'delete'; row: Category }
const key = (item: Pair) => `${item.first}-${item.second}`
const name = (item: Pair) => `${item.first_name} / ${item.second_name}`

function categoryTree(items: Pair[], rows: Pair[]) {
  const existing = new Set(rows.map(key))
  const groups = new Map<number, Pair[]>()
  for (const item of items) {
    if (existing.has(key(item))) continue
    const group = groups.get(item.first)
    if (group) group.push(item)
    else groups.set(item.first, [item])
  }
  return Array.from(groups, ([first, children]) => ({
    value: String(first), title: children[0].first_name, selectable: false,
    children: children.map(item => ({ value: key(item), title: item.second_name, path: name(item) })),
  }))
}

export function MPCategories({ path, canManage }: { path: ApiPath; canManage: boolean }) {
  const [list, reload] = useRequest<List>(`${path}/categories`)
  const [edit, setEdit] = useState<Edit>()
  const [notice, setNotice] = useState('')
  const data = list.status === 'success' ? list.data : undefined
  const full = data && (data.quota <= 0 || data.categories.length >= data.category_limit)
  return <section className="panel">
    <PanelHeading title="服务类目" action={<Space>
      <Button onClick={() => { setNotice(''); reload() }} loading={list.status === 'loading'}>刷新</Button>
      {canManage && <Button type="primary" disabled={!data || full} onClick={() => setEdit({ action: 'add' })}>添加类目</Button>}
    </Space>} />
    {!canManage && <Alert className="account-detail-notice" showIcon type="info" title="当前仅可查看。请联系工作空间所有者，在「团队 → 角色权限」中开启「管理服务类目和资质」。" />}
    {canManage && full && <Alert className="account-detail-notice" showIcon type="warning"
      title={data.quota <= 0 ? '本周期添加次数已用完，暂时无法添加或更换类目。' : '已达到类目数量上限，添加或更换前请先清理不再使用的类目。'} />}
    <div className="account-privacy-heading subtle">
      <span>{data && `已设置 ${data.categories.length} / ${data.category_limit} 个 · 本周期剩余添加次数 ${data.quota} / ${data.limit}`}</span>
      <span role="status">{notice}</span>
    </div>
    {list.status !== 'success' ? <ReadState error={list.status === 'error' && list.error} retry={reload} /> :
      <Table<Category> size="small" pagination={false} rowKey={key} dataSource={list.data.categories}
        locale={{ emptyText: '还没有设置服务类目' }} columns={[
          { title: '序号', width: 64, render: (_, __, i) => i + 1 },
          { title: '服务类目', render: (_, row) => name(row) },
          { title: '审核状态', width: 124, render: (_, row) => <Tag color={['default', 'warning', 'error', 'success'][row.audit_status]}>
            {['未知', '审核中', '未通过', '已通过'][row.audit_status] || '未知'}</Tag> },
          { title: '驳回原因', render: (_, row) => row.audit_reason || '—' },
          { title: '操作', width: 260, hidden: !canManage, render: (_, row) => <Space>
            {row.audit_status === 2 && <Button size="small" onClick={() => setEdit({ action: 'modify', row })}>补充资质</Button>}
            {[2, 3].includes(row.audit_status) && <Button size="small" disabled={full} onClick={() => setEdit({ action: 'add', previous: row })}>更换类目</Button>}
            {[2, 3].includes(row.audit_status) && <Button size="small" danger onClick={() => setEdit({ action: 'delete', row })}>删除</Button>}
          </Space> },
        ]} />}
    <div className="action-row"><div><h3>设置主营类目</h3>
      <p className="subtle">请用对应小程序登录微信公众平台，在「设置 → 基本设置 → 服务类目」中，从已通过审核的类目里选择主营类目。</p></div>
      <Button href="https://mp.weixin.qq.com/" target="_blank" rel="noopener noreferrer">前往微信公众平台</Button>
    </div>
    {canManage && edit && data && <CategoryModal path={path} edit={edit} rows={data.categories} close={() => setEdit(undefined)}
      saved={() => { setNotice(edit.action === 'delete' ? '类目已删除' :
        edit.action === 'add' && edit.previous ? '新类目已提交，审核通过后可手动删除原类目。' : '已提交，请刷新查看微信审核结果'); setEdit(undefined); reload() }} />}
  </section>
}

function CategoryModal({ path, edit, rows, close, saved }: {
  path: ApiPath; edit: Edit; rows: Category[]; close: () => void; saved: () => void
}) {
  const { action } = edit
  const [options, retry] = useRequest<Option[]>(action === 'delete' ? null : `${path}/categories/options`)
  const [selected, setSelected] = useState(action === 'add' ? '' : key(edit.row))
  const [files, setFiles] = useState<Record<string, File | undefined>>({})
  const [custom, setCustom] = useState('')
  const [busy, setBusy] = useState(false)
  const items = options.status === 'success' ? options.data : []
  const item = items.find(v => key(v) === selected)
  const required = item?.sensitive || action === 'modify' || Boolean(item?.groups.length)
  const manual = required && !item?.groups.length
  const ready = !required || (Object.values(files).some(Boolean) && (!manual || custom.trim() !== ''))
  async function submit() {
    const pair = action === 'add' ? item : edit.row
    if (!pair) return false
    setBusy(true)
    try {
      const certificates = []
      for (const [label, file] of Object.entries(files)) {
        if (!file) continue
        if (file.size > 2 * 1024 * 1024) throw Error('请上传不超过 2 MB 的图片。')
        const body = new FormData()
        body.append('file', file)
        const result = await api<{ media_id: string }>(`${path}/categories/file`, { method: 'POST', body })
        certificates.push({ key: manual ? custom.trim() : label, value: result.media_id })
      }
      await api(`${path}/categories/${action}`, { method: 'POST', body: { first: pair.first, second: pair.second, certificates } })
      saved()
    } finally { setBusy(false) }
  }
  if (action === 'delete') return <ActionModal danger title="删除类目" run={submit} close={close}>
    删除「{name(edit.row)}」后，将无法再以此类目提交代码审核。重新添加会占用添加次数。
  </ActionModal>
  const previous = action === 'add' ? edit.previous : undefined
  return <ActionModal title={previous ? '更换类目' : action === 'add' ? '添加类目' : '补充资质'} run={submit} close={close} okText={previous ? '提交新类目' : '提交审核'}
    disabled={!item || !ready} modalProps={{ width: 672, styles: { body: { maxHeight: '65vh', overflowY: 'auto', padding: '8px 2px' } } }}>
    {options.status !== 'success' ? <ReadState error={options.status === 'error' && options.error} retry={retry} /> :
      <Form layout="vertical" disabled={busy}>
        {previous && <Alert className="account-detail-notice" type="info" showIcon title={`原类目：${name(previous)}`}
          description="提交新类目会占用一次添加额度。原类目会保留，待新类目审核通过后可手动删除。" />}
        {action === 'add' ? <Form.Item label={previous ? '新类目' : '服务类目'} htmlFor="category">
          <TreeSelect<string> id="category" placeholder="展开一级类目选择，或输入关键词搜索" treeExpandAction="click"
            treeData={categoryTree(items, rows)} treeNodeLabelProp="path" showSearch={{ treeNodeFilterProp: 'title' }}
            notFoundContent="没有可添加的匹配类目" onChange={v => { setSelected(v); setFiles({}); setCustom('') }} />
        </Form.Item> :
          <Alert type="warning" showIcon title={name(edit.row)} description={item ? edit.row.audit_reason : '当前主体已无法选择此类目，请前往微信公众平台核对。'} />}
        {item && <div key={selected}>
          {item.remark && <p>{item.remark}</p>}
          {!required ? <p>该类目无需提交资质。</p> : <>
            <div className="category-doc-heading"><strong>资质材料</strong><span className="subtle">JPG、PNG、GIF · 每张不超过 2 MB</span></div>
            {manual && <Form.Item label="资质名称" htmlFor="certificate"><Input id="certificate" value={custom} onChange={e => setCustom(e.target.value)} /></Form.Item>}
            {(manual ? [[{ name: '资质图片', url: '' }]] : item.groups).map((group, i) => group.map(doc =>
              <div key={i + doc.name} className="category-document">
                <div className="category-doc-title">
                  {item.groups.length > 1 && <Tag>第 {i + 1} 组</Tag>}
                  <span>{doc.name}</span>
                  {/^https?:\/\//.test(doc.url) && <a href={doc.url} target="_blank" rel="noopener noreferrer">查看示例 <ExportOutlined /></a>}
                </div>
                <CertificateUpload name={doc.name} busy={busy} file={files[doc.name]}
                  onChange={file => setFiles(current => ({ ...current, [doc.name]: file }))} />
              </div>))}
          </>}
        </div>}
      </Form>}
  </ActionModal>
}

export function CertificateUpload({ name, busy, file, onChange }: {
  name: string; busy: boolean; file?: File; onChange: (file?: File) => void
}) {
  const [error, setError] = useState('')
  const props = {
    accept: 'image/jpeg,image/png,image/gif', disabled: busy, showUploadList: false, maxCount: 1,
    beforeUpload(next: File) {
      const message = !['image/jpeg', 'image/png', 'image/gif'].includes(next.type)
        ? '请选择 JPG、PNG 或 GIF 图片。' : next.size > 2 * 1024 * 1024 ? '图片超过 2 MB，请压缩后重试。' : ''
      setError(message)
      onChange(message ? undefined : next)
      return Upload.LIST_IGNORE
    },
  }
  return <>
    {file ? <div className="category-doc-file">
      <CertificatePreview file={file} />
      <div className="category-doc-meta">
        <div title={file.name}>{file.name}</div>
        <span className="subtle">{Math.ceil(file.size / 1024)} KB · 待提交</span>
      </div>
      <Upload {...props}><Button type="text" icon={<SwapOutlined />} aria-label={`更换${name}`}>更换</Button></Upload>
      <Button type="text" danger icon={<DeleteOutlined />} aria-label={`移除${name}`} onClick={() => onChange()} disabled={busy}>移除</Button>
    </div> : <Upload.Dragger {...props}>
      <div className="category-doc-drop"><CloudUploadOutlined /><span><strong>选择{name}</strong> 或拖放图片到这里</span></div>
    </Upload.Dragger>}
    {error && <p className="account-action-error" role="alert">{error}</p>}
  </>
}

function CertificatePreview({ file }: { file: File }) {
  const [url, setURL] = useState<string>()
  useEffect(() => {
    const src = URL.createObjectURL(file)
    setURL(src)
    return () => URL.revokeObjectURL(src)
  }, [file])
  return <Image width={48} height={48} src={url} alt={file.name} styles={{ image: { objectFit: 'cover', borderRadius: 6 } }} />
}

export function AuditCategories({ path, value, onChange }: { path: ApiPath; value: string; onChange: (v: string) => void }) {
  const [result, retry] = useRequest<AuditItem[]>(`${path}/categories/audit`)
  const [advanced, setAdvanced] = useState(false)
  const [selected, setSelected] = useState<number[]>([])
  return <Form.Item label="提审类目（选填）" extra="最多选择 5 项。留空沿用微信配置，不会修改主营类目。">
    {advanced ? <Input.TextArea aria-label="页面类目 JSON 数组" value={value} onChange={e => onChange(e.target.value)} /> :
      result.status !== 'success' ? <ReadState error={result.status === 'error' && result.error} retry={retry} /> :
        <Select mode="multiple" maxCount={5} aria-label="提审类目" placeholder="选择已配置的类目" value={selected}
          notFoundContent="请先添加服务类目并等待审核通过" options={result.data.map((v, i) => ({
            value: i, label: [v.first_class, v.second_class, v.third_class].filter(Boolean).join(' / '),
          }))} onChange={ids => { setSelected(ids); onChange(ids.length ? JSON.stringify(ids.map(i => result.data[i])) : '') }} />}
    <Button size="small" type="link" onClick={() => { if (advanced) { setSelected([]); onChange('') }; setAdvanced(!advanced) }}>
      {advanced ? '清空并返回类目选择' : '编辑高级 JSON'}</Button>
  </Form.Item>
}
