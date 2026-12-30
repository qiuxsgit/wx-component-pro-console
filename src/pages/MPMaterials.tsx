import { useEffect, useRef, useState } from 'react'
import { Alert, Button, Checkbox, Input, Modal, Select, Space, Table, Tabs, Tag, Typography } from 'antd'
import { ArrowLeftOutlined, CloudUploadOutlined, FileDoneOutlined, PlusOutlined, UploadOutlined } from '@ant-design/icons'
import { Link, useSearchParams } from 'react-router-dom'
import { api, directUpload, errorText, type ApiPath, type UploadForm } from '../lib/api'
import { authorizerPath, workspacePath, type WeChatAccount } from '../lib/model'
import { emptyForm, files, label, materialQuery, profiles, stamp, type Category, type Draft, type Material, type Refs } from '../lib/mpFiling'
import { fieldError, profileFields } from '../lib/mpFilingFields'
import { useRequest } from '../lib/useRequest'
import { Loading, RequestError } from '../ui'
import { Fields, firstError, useDictionaries } from './MPFilingFields'
import './mpFiling.css'

export { materialQuery }
export const libraryPath = (tid: string): ApiPath => `${workspacePath(tid)}/filing-materials`
const categories = { subject: '主体资料', person: '负责人资料', file: '证明材料' }
const pageSize = 20
const gif = ['account_supplemental', 'qualification_other', 'auth_ident_material']

export async function upload(path: ApiPath, slot: string, file: File, draft?: Draft, signal?: AbortSignal) {
  const target = draft ? { slot, id: draft.id, revision: draft.revision } : { slot }
  const form = await api<UploadForm>(`${path}/upload-token`, {
    method: 'POST', signal, body: { ...target, name: file.name, content_type: file.type, size: file.size },
  })
  signal?.throwIfAborted()
  const key = await directUpload(form, file, signal)
  signal?.throwIfAborted()
  return api<Material>(`${path}/upload-confirm`, { method: 'POST', signal, body: { ...target, key, ticket: form.ticket } })
}

export function FileSlot({ slot, bound, onUpload, onPick, onRemove, invalid, combined, guidance }: {
  guidance?: { status: string; hint: string }
  slot: string; bound?: boolean; onUpload: (file: File) => Promise<void>; onPick?: () => void; onRemove?: () => void; invalid?: boolean; combined?: boolean
}) {
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const video = slot === 'promise_video'
  const allowGif = gif.includes(slot.split(':')[0]) && !combined
  const accept = video ? 'video/mp4' : 'image/jpeg,image/png' + (allowGif ? ',image/gif' : '')
  const tip = video ? 'MP4 视频' : 'JPG、PNG' + (allowGif ? '、GIF' : '') + '，最大 2 MB'
  async function send(file?: File) {
    if (!file || busy || input.current?.matches(':disabled')) return
    if (!file.size || !accept.split(',').includes(file.type) || !video && file.size > 2 * 1024 * 1024) {
      setError('请选择非空文件。' + tip)
      return
    }
    setBusy(true)
    setError('')
    try { await onUpload(file) } catch (cause) { setError(errorText(cause)) } finally { setBusy(false) }
  }
  return <div className="filing-slot" data-invalid={!!invalid} onDragOver={e => e.preventDefault()}
    onDrop={e => { e.preventDefault(); void send(e.dataTransfer.files[0]) }}>
    <div className="filing-icon">{bound ? <FileDoneOutlined /> : <CloudUploadOutlined />}</div>
    <div className="filing-slot-label"><strong>{label(slot)}</strong>
      {guidance && <> <Tag color={guidance.status === '必传' ? 'processing' : undefined}>{guidance.status}</Tag>
        <div>{guidance.hint}</div></>}
      <div className="subtle" role="status">{busy ? '正在上传并保存到资料库…' : bound ? '已入库 · 已关联材料' : '拖到这里或选择文件 · ' + tip}</div>
      {(error || invalid) && <Typography.Text type="danger" role="alert">{error || '请提供这份材料'}</Typography.Text>}
    </div>
    <input hidden ref={input} type="file" accept={accept} aria-label={label(slot)}
      onChange={e => { void send(e.target.files?.[0]); e.target.value = '' }} />
    <Button icon={<UploadOutlined />} loading={busy} onClick={() => input.current?.click()}>{error ? '重新上传' : bound ? '更换' : '上传文件'}</Button>
    {onPick && <Button type="link" disabled={busy} onClick={onPick}>从资料库选择</Button>}
    {bound && onRemove && <Button type="text" disabled={busy} onClick={onRemove}>解除关联</Button>}
  </div>
}

interface Page { items: Material[]; total: number; delete: boolean }
export function MaterialList({ tid, category, slot, refs, choose, reload = 0, combined }: {
  tid: string; category: Category; slot?: string; refs?: Refs; choose?: (item: Material) => void; reload?: number; combined?: boolean
}) {
  const [page, setPage] = useState(1)
  const [q, setQuery] = useState('')
  const [match, setMatch] = useState(true)
  const [detail, setDetail] = useState<{ item: Material; remove: boolean; trigger: HTMLElement }>()
  const [error, setError] = useState('')
  const path = libraryPath(tid)
  const filter = slot ? materialQuery(slot, refs ?? {}) : { category }
  const params = new URLSearchParams({ ...filter, q, page: String(page), page_size: String(pageSize) })
  if (!match) { params.delete('subject_id'); params.delete('person_id') }
  const [result, refresh] = useRequest<Page>(`${path}?${params}`, { revision: reload })
  const actions = (item: Material, canDelete: boolean) => {
    const active = item.state === 'active'
    if (choose) return <Button type="link" disabled={!active || (combined && item.content_type === 'image/gif')} onClick={() => choose(item)}>选择</Button>
    return <Space>
      {active && <Button type="link" onClick={e => setDetail({ item, remove: false, trigger: e.currentTarget })}>查看</Button>}
      {canDelete && <Button type="link" danger onClick={e => setDetail({ item, remove: true, trigger: e.currentTarget })}>{active ? '删除' : '重试清理'}</Button>}
    </Space>
  }
  return <>
    <section className="table-panel">
      <div className="table-tools"><Input.Search aria-label="搜索资料" allowClear placeholder="搜索资料名称" style={{ width: 290 }}
        onSearch={v => { setQuery(v.trim()); setPage(1) }} />
        {('subject_id' in filter || 'person_id' in filter) && <Checkbox checked={match}
          onChange={e => { setMatch(e.target.checked); setPage(1) }}>仅当前关联的主体或负责人</Checkbox>}
      </div>
      {result.status === 'loading' ? <Loading /> : result.status === 'error' ? <RequestError error={result.error} retry={refresh} /> :
        <Table<Material> size="small" rowKey="id" tableLayout="fixed" dataSource={result.data.items}
          locale={{ emptyText: q || choose ? '没有匹配的资料' : '还没有' + categories[category] }}
          pagination={{ current: page, pageSize, total: result.data.total, onChange: setPage, showSizeChanger: false, hideOnSinglePage: true }}
          columns={[
            { title: '序号', width: 60, render: (_, __, i) => (page - 1) * pageSize + i + 1 },
            { title: '资料名称', ellipsis: true, render: (_, item) => item.name || '待清理的原件' },
            { title: '资料类型', render: (_, item) => <>{label(item.purpose)}{item.state === 'deleting' && <Typography.Text type="warning"> · 待清理</Typography.Text>}</> },
            { title: '更新时间', width: 170, render: (_, item) => stamp(item.updated_at) },
            { title: '操作', width: choose ? 78 : 176, render: (_, item) => actions(item, result.data.delete) },
          ]} />}
    </section>
    {error && <Alert type="error" title={error} />}
    {detail && <MaterialDetail path={path} {...detail} close={() => { setDetail(undefined); detail.trigger.focus() }} done={message => {
      setDetail(undefined)
      setError(message)
      if (result.status === 'success' && result.data.items.length === 1 && page > 1 && !message) setPage(page - 1)
      else refresh()
    }} />}
  </>
}

function MaterialDetail({ path, item, remove, close, done }: {
  path: ApiPath; item: Material; remove: boolean; close: () => void; done: (error: string) => void
}) {
  const url: ApiPath = `${path}/${item.id}`
  const [result, retry] = useRequest<Material>(remove ? `${url}?impact=1` : url)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const m = result.status === 'success' ? result.data : undefined
  async function confirm() {
    if (!remove || !m || busy) return
    setBusy(true)
    try { await api(url, { method: 'DELETE' }); done('') }
    catch (cause) { done(errorText(cause)) }
  }
  return <Modal open centered width={640} title={remove ? '删除资料' : '资料详情'} onCancel={close} closable={!busy} mask={{ closable: !busy }} keyboard={!busy}
    footer={<Space><Button disabled={busy} onClick={close}>{remove ? '取消' : '关闭'}</Button>
      {remove && <Button type="primary" danger disabled={!m} loading={busy} onClick={() => void confirm()}>确认删除</Button>}</Space>}>
    {result.status === 'error' ? <RequestError error={result.error} retry={retry} /> : !m ? <Loading /> : <>
      <p className="filing-wrap"><strong>{m.name || label(m.purpose)}</strong> · {label(m.purpose)} · {stamp(m.updated_at)}</p>
      {remove ? <>
        <p>关联的小程序 · {m.applications?.join('、') || '无可见账号'}{m.hidden ? '，另有 ' + m.hidden + ' 个无权查看的账号' : ''}</p>
        <Alert type="warning" title="删除后无法恢复" description={<>资料、对应原件和申请中的副本将被清除，其他成员也无法继续使用。办理和补件时需要重新提供。
          {m.category !== 'file' && '独立上传的证件仍保留。'}微信已收到的材料、办理记录和回调审计不会撤回。</>} />
      </> : <>
        {m.form && <dl className="account-detail-fields">{profileFields(m.purpose, m.form, {}).map(field =>
          <div key={field.key}><dt>{field.title}</dt><dd>{field.value || '—'}</dd></div>)}</dl>}
        {m.url && !failed && (m.content_type === 'video/mp4' ? <video className="filing-preview" src={m.url} controls onError={() => setFailed(true)} />
          : <img className="filing-preview" src={m.url} referrerPolicy="no-referrer" alt={m.name} onError={() => setFailed(true)} />)}
        {failed && <Alert type="error" title="原件预览失败" action={<Button onClick={() => { setFailed(false); retry() }}>重新获取</Button>} />}
      </>}
    </>}
  </Modal>
}

function Add({ category, tid, accounts, close, done }: {
  category: Category; tid: string; accounts: WeChatAccount[]; close: () => void; done: () => void
}) {
  const [slot, setSlot] = useState({ subject: 'subject', person: 'contact', file: 'license' }[category])
  const controller = useRef(new AbortController())
  useEffect(() => {
    const c = controller.current
    return () => c.abort()
  }, [])
  const [appid, setAppid] = useState<string | undefined>(accounts[0]?.appid)
  const [form, setForm] = useState(() => emptyForm())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [validate, setValidate] = useState(false)
  const area = useRef<HTMLDivElement>(null)
  const dictionary = slot === 'subject' || slot.endsWith('_principal')
  const { data, feedback } = useDictionaries(dictionary && appid ? `${authorizerPath(tid, appid)}/filing` : undefined,
    slot === 'subject' ? ['districts', 'subjects', 'certificates'] : ['subjects', 'certificates'])
  const next = structuredClone(form)
  if (slot === 'legal_person') next.icp_subject.legal_person_info ??= {}
  const fields = category === 'file' ? [] : profileFields(slot, next, {}, appid ? data : undefined)
  async function add(file?: File) {
    if (fields.some(fieldError)) {
      setValidate(true)
      requestAnimationFrame(() => firstError(area.current))
      return
    }
    setBusy(true)
    setError('')
    try {
      if (file) await upload(libraryPath(tid), slot, file, undefined, controller.current.signal)
      else await api(libraryPath(tid), { method: 'POST', signal: controller.current.signal, body: { slot, form: next } })
      done()
    } catch (cause) { setError(errorText(cause)) } finally { setBusy(false) }
  }
  return <Modal open centered width={720} title={category === 'file' ? '上传证明材料' : '新增' + categories[category]}
    onCancel={close} keyboard={!busy} mask={{ closable: !busy }} closable={!busy}
    footer={<Space><Button onClick={close} disabled={busy}>取消</Button>
      {category !== 'file' && <Button type="primary" loading={busy} onClick={() => void add()}>保存资料</Button>}</Space>}>
    <div ref={area}>
      {category !== 'subject' && <Select aria-label="资料类型" style={{ width: '100%', marginBottom: 14 }} disabled={busy} value={slot}
        options={Object.entries(category === 'file' ? files : profiles).filter(([v]) => v !== 'subject').map(([value, label]) => ({ label, value }))}
        onChange={v => { setSlot(v); setForm(emptyForm()); setValidate(false); setError('') }} />}
      {dictionary && accounts.length > 0 && <div className="filing-bar">
        <Select aria-label="微信字典来源" placeholder="请选择小程序读取微信选项"
          value={appid} options={accounts.map(a => ({ value: a.appid, label: '从小程序读取微信选项 · ' + (a.nick_name || a.appid) }))}
          onChange={setAppid} />
        {appid && <Button onClick={() => setAppid(undefined)}>手填代码</Button>}
      </div>}
      {dictionary && !appid && <p>请按微信备案资料填写单位性质、证件类型及地区代码。也可由办理人在申请中从微信选项选择后自动入库。</p>}
      {feedback}
      {category === 'file' ? <FileSlot key={slot} slot={slot} onUpload={add} /> :
        <Fields fields={fields} changed={() => setForm(next)} validate={validate} />}
      {error && <Alert type="error" title={error} />}
    </div>
  </Modal>
}

export function MPMaterials({ tid, accounts, manage }: { tid: string; accounts: WeChatAccount[]; manage?: boolean }) {
  const [category, setCategory] = useState<Category>('file')
  const [add, setAdd] = useState<HTMLElement>()
  function closeAdd() { setAdd(undefined); add?.focus() }
  const [reload, setReload] = useState(0)
  const [params] = useSearchParams()
  const account = accounts.find(a => a.appid === params.get('appid') && a.account_type === 2)
  return <>
    <div className="page-heading"><div><h1>认证与备案资料库</h1>
      <p className="subtle">资料长期保存在当前工作空间，可由已获授权的成员查看和复用。</p></div>
      {account && <Link to={`${authorizerPath(tid, account.appid)}/filing`}><ArrowLeftOutlined /> 返回{account.nick_name || account.appid}</Link>}
    </div>
    <Tabs activeKey={category} items={Object.entries(categories).map(([key, label]) => ({ key, label }))} onChange={v => setCategory(v as Category)}
      tabBarExtraContent={<Button type="primary" icon={category === 'file' ? <UploadOutlined /> : <PlusOutlined />} onClick={e => setAdd(e.currentTarget)}>
        {category === 'file' ? '上传材料' : '新增' + categories[category]}</Button>} />
    <MaterialList key={category} tid={tid} category={category} reload={reload} />
    {add && <Add category={category} tid={tid} accounts={manage ? accounts.filter(a => a.account_type === 2 && a.auth_status === 1) : []}
      close={closeAdd} done={() => { closeAdd(); setReload(n => n + 1) }} />}
  </>
}
