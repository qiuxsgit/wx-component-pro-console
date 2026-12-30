import { useRef, useState } from 'react'
import { HolderOutlined, ReloadOutlined } from '@ant-design/icons'
import { Alert, Button, Checkbox, Empty, Input, Modal, Segmented, Select, Space, Table, Tag, Typography } from 'antd'
import { ApiError, errorText, type ApiPath } from '../lib/api'
import { authorizerPath } from '../lib/model'
import { parseTemplateFields, postSubscription, type Category, type Keyword, type MessageList, type MessageTemplate, type PublicTemplate } from '../lib/subscribeMessages'
import { useRequest } from '../lib/useRequest'
import { Loading, RequestError } from '../ui'

type Props = { tid: string; appid: string; canManage: boolean; canSend: boolean }
type Dialog = { kind: 'detail' | 'send' | 'delete'; item: MessageTemplate }
  | { kind: 'keywords' | 'add'; item: PublicTemplate } | { kind: 'added'; id: string } | { kind: 'deleted' }
const pageSize = 20
const modal = { open: true, centered: true, width: 820, className: 'subscribe-dialog' }
const typeLabel = (type: number) => type === 2 ? '一次性' : type === 3 ? '长期' : '其他'
const invalid = '无法完整识别模板字段，请查看详情并核对微信模板。'

function TemplateID({ id }: { id: string }) {
  return <Typography.Text className="account-detail-mono" copyable={{ text: id }} title={id}><span>{id}</span></Typography.Text>
}

export function MPSubscribe(props: Props) {
  const path = `${authorizerPath(props.tid, props.appid)}/subscribe-messages` as const
  return <Templates key={`${path}:${props.canManage}:${props.canSend}`} {...props} path={path} />
}

function Templates({ path, appid, canManage, canSend }: Props & { path: ApiPath }) {
  const [library, setLibrary] = useState('我的模板')
  const [dialog, setDialog] = useState<Dialog>()
  const trigger = useRef<HTMLButtonElement | null>(null)
  const refreshButton = useRef<HTMLButtonElement>(null)
  const [category, setCategory] = useState<number>()
  const [page, setPage] = useState(1)
  const mine = library === '我的模板'
  const [templates, reload] = useRequest<MessageList<MessageTemplate>>(mine ? `${path}/templates` : null)
  const [categories, refresh] = useRequest<MessageList<Category>>(mine ? null : `${path}/categories`)
  const options = categories.status === 'success' ? categories.data.items : []
  const selected = options.find(c => c.id === category) ?? options[0]
  const start = (page - 1) * pageSize
  const [titles, reloadTitles] = useRequest<MessageList<PublicTemplate>>(selected
    ? `${path}/public-templates?category_id=${selected.id}&start=${start}&limit=${pageSize}` : null)
  const rows = templates.status === 'success' ? templates.data.items : []
  const added = dialog?.kind === 'added' ? rows.find(t => t.template_id === dialog.id) : undefined
  function close() {
    setDialog(undefined)
    const button = trigger.current?.isConnected ? trigger.current : refreshButton.current
    button?.focus()
  }
  function changed(id?: string) {
    setLibrary('我的模板')
    reload()
    setDialog(id ? { kind: 'added', id } : { kind: 'deleted' })
  }
  function sendButton(item: MessageTemplate) {
    const valid = parseTemplateFields(item.content).length > 0
    return canSend && <Button size="small" type="link" disabled={!valid} title={valid ? undefined : invalid}
      onClick={() => setDialog({ kind: 'send', item })}>测试发送</Button>
  }
  return <section className="table-panel" onClickCapture={event => {
    if (!dialog && event.target instanceof Element) trigger.current = event.target.closest('button')
  }}>
    <div className="table-tools">
      <Segmented options={['我的模板', '公共模板库']} value={library} onChange={value => {
        setLibrary(value)
        if (value === '我的模板') reload()
        else { setPage(1); refresh(); reloadTitles() }
      }} />
      <Space>
        {!mine && <Select aria-label="服务类目" value={selected?.id} placeholder="服务类目" options={options.map(c => ({ label: c.name, value: c.id }))}
          onChange={id => { setCategory(id); setPage(1) }} />}
        <Button ref={refreshButton} icon={<ReloadOutlined />} onClick={() => { if (mine) reload(); else { refresh(); reloadTitles() } }}>刷新</Button>
      </Space>
    </div>
    {mine && (templates.status === 'error' ? <RequestError error={templates.error} retry={reload} /> :
      <Table<MessageTemplate> size="small" rowKey="template_id" tableLayout="fixed" loading={templates.status === 'loading'} dataSource={rows}
        locale={{ emptyText: '暂无模板，可从公共模板库选用。' }} pagination={false} columns={[
          { title: '序号', width: 56, render: (_, __, index) => index + 1 },
          { title: '模板标题', width: '30%', render: (_, item) => {
            const summary = parseTemplateFields(item.content).map(field => field.label).join('、')
            return <>{item.title}<div className="subscribe-summary subtle" title={summary}>{summary || '无法识别字段，请查看详情'}</div></>
          } },
          { title: '类型', width: 86, render: (_, item) => <Tag>{typeLabel(item.type)}</Tag> },
          { title: '模板 ID', render: (_, item) => <div className="subscribe-id"><TemplateID id={item.template_id} /></div> },
          { title: '操作', width: 200, render: (_, item) => <>
            <Button size="small" type="link" onClick={() => setDialog({ kind: 'detail', item })}>详情</Button>
            {sendButton(item)}
            {canManage && <Button size="small" type="link" danger onClick={() => setDialog({ kind: 'delete', item })}>删除</Button>}
          </> },
        ]} />)}
    {!mine && (categories.status === 'error' ? <RequestError error={categories.error} retry={refresh} /> :
      categories.status === 'loading' ? <Loading /> : !selected ? <Empty description="暂无订阅消息类目，请核对小程序服务类目。" /> :
      titles.status === 'error' ? <RequestError error={titles.error} retry={reloadTitles} /> :
      <Table<PublicTemplate> size="small" rowKey="tid" tableLayout="fixed" loading={titles.status === 'loading'}
        locale={{ emptyText: '此类目暂无公共模板' }} dataSource={titles.status === 'success' ? titles.data.items : []}
        pagination={{ pageSize, current: page, total: titles.status === 'success' ? titles.data.total : 0, onChange: setPage, showSizeChanger: false, hideOnSinglePage: true }}
        columns={[
          { title: '序号', width: 56, render: (_, __, index) => start + index + 1 },
          { title: '模板标题', width: '30%', render: (_, item) => <>{item.title}<div className="subtle">公共标题 ID · {item.tid}</div></> },
          { title: '类型', width: 86, render: (_, item) => <Tag>{typeLabel(item.type)}</Tag> },
          { title: '所属类目', render: (_, item) => options.find(c => c.id === item.category_id)?.name ?? selected.name },
          { title: '操作', width: 180, render: (_, item) => <>
            <Button size="small" type="link" onClick={() => setDialog({ kind: 'keywords', item })}>查看关键词</Button>
            {canManage && <Button size="small" type="link" onClick={() => setDialog({ kind: 'add', item })}>选用</Button>}
          </> },
        ]} />)}
    {dialog?.kind === 'detail' && <Modal {...modal} title="模板详情" onCancel={close} footer={<>{sendButton(dialog.item)}<Button onClick={close}>关闭</Button></>}>
      <h2>{dialog.item.title} · {typeLabel(dialog.item.type)}</h2>
      <TemplateID id={dialog.item.template_id} />
      <div className="subscribe-grid">
        <div><h3>字段</h3><p>{dialog.item.content}</p>
          {!parseTemplateFields(dialog.item.content).length && <Alert type="warning" title={invalid} />}
          {Object.entries(dialog.item.enums ?? {}).map(([key, values]) => <p key={key}>{key} 可选值 · {values.join('、')}</p>)}
        </div>
        <aside><h3>示例</h3><p>{dialog.item.example || '暂无示例'}</p></aside>
      </div>
    </Modal>}
    {(dialog?.kind === 'keywords' || dialog?.kind === 'add') && <Keywords path={path} item={dialog.item} select={dialog.kind === 'add'} close={close} changed={changed} />}
    {dialog?.kind === 'delete' && <DeleteTemplate path={path} appid={appid} item={dialog.item} close={close} changed={changed} />}
    {dialog?.kind === 'send' && <TestSend path={path} appid={appid} item={dialog.item} close={close} />}
    {(dialog?.kind === 'added' || dialog?.kind === 'deleted') && <Modal {...modal} width={520} title={dialog.kind === 'added' ? '模板已添加' : '模板已删除'}
      onCancel={close} footer={<>{added && sendButton(added)}<Button onClick={close}>查看我的模板</Button></>}>
      {dialog.kind === 'added' && <p>模板 ID <TemplateID id={dialog.id} /></p>}
      {templates.status === 'loading' ? <Loading /> : (templates.status === 'error' || (dialog.kind === 'added' && !added)) &&
        <Alert type="warning" title="暂未读取到最新列表，请刷新核对。" action={<Button onClick={reload}>刷新我的模板</Button>} />}
    </Modal>}
  </section>
}

type EditorProps = { path: ApiPath; appid: string; item: MessageTemplate; close: () => void }

function useWrite() {
  const locked = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [unknown, setUnknown] = useState(false)
  async function run(write: () => Promise<void>) {
    if (locked.current) return
    locked.current = true
    setBusy(true)
    setError('')
    try { await write() }
    catch (cause) {
      const rejected = cause instanceof ApiError && Number.isInteger(cause.code) && cause.code >= 400 && cause.code < 600 &&
        cause.subCode !== 50203 && (cause.code < 500 || (typeof cause.subCode === 'number' && Math.floor(cause.subCode / 100) === cause.code))
      if (!rejected) {
        setUnknown(true)
      } else {
        locked.current = false
        setError(errorText(cause))
      }
    } finally { setBusy(false) }
  }
  return { busy, unknown, error, run }
}

function DeleteTemplate({ path, appid, item, close, changed }: EditorProps & { changed: () => void }) {
  const { busy, error, unknown, run } = useWrite()
  return <Modal {...modal} width={500} title={`删除「${item.title}」？`} onCancel={() => !busy && close()}
    footer={<><Button disabled={busy} onClick={close}>取消</Button>
      {!unknown && <Button danger type="primary" loading={busy} onClick={() => run(async () => {
        await postSubscription(`${path}/templates/delete`, { template_id: item.template_id })
        changed()
      })}>确认删除</Button>}</>}>
    <p>小程序 · {appid}</p><TemplateID id={item.template_id} />
    <Alert type={error ? 'error' : 'warning'} showIcon title={unknown ? '删除结果未知，请先刷新我的模板核实。' : error || '删除后此 ID 将失效，使用它的业务将无法继续发送消息。'} />
  </Modal>
}

function Keywords({ path, item, select, close, changed }: {
  path: ApiPath; item: PublicTemplate; select: boolean; close: () => void; changed: (id: string) => void
}) {
  const [result, retry] = useRequest<MessageList<Keyword>>(`${path}/keywords?tid=${encodeURIComponent(item.tid)}`)
  const [chosen, setChosen] = useState<Keyword[]>([])
  const [scene, setScene] = useState('')
  const dragged = useRef<number | null>(null)
  const { busy, unknown, error, run } = useWrite()
  const count = Array.from(scene.trim()).length
  function move(from: number, to: number) {
    if (busy || unknown || to < 0 || to >= chosen.length) return
    const sorted = [...chosen]
    sorted.splice(to, 0, ...sorted.splice(from, 1))
    setChosen(sorted)
  }
  const keywords = result.status === 'success' && result.data.items.map(field => {
    const checked = chosen.some(k => k.kid === field.kid)
    const text = <span><strong>{field.name}</strong> {field.rule}<span className="subtle">示例 · {field.example || '暂无'}</span></span>
    return select ? <Checkbox key={field.kid} checked={checked} disabled={busy || unknown || (!checked && chosen.length >= 5)}
      onChange={() => setChosen(checked ? chosen.filter(k => k.kid !== field.kid) : [...chosen, field])}>{text}</Checkbox>
      : <div key={field.kid}>{text}</div>
  })
  return <Modal {...modal} title={`${select ? '选用模板' : '查看关键词'} · ${item.title}`} onCancel={() => !busy && close()}
    footer={<><Button disabled={busy} onClick={close}>{select ? '取消' : '关闭'}</Button>
      {select && !unknown && <Button type="primary" loading={busy} disabled={chosen.length < 2 || !count || count > 15}
        onClick={() => run(async () => {
          const result = await postSubscription<{ template_id: string }>(`${path}/templates`, {
            tid: item.tid, kid_list: chosen.map(field => field.kid), scene_desc: scene.trim(),
          })
          if (!result.template_id) throw new Error()
          changed(result.template_id)
        })}>添加模板</Button>}</>}>
    {result.status === 'loading' ? <Loading /> : result.status === 'error' ? <RequestError error={result.error} retry={retry} /> :
      !result.data.items.length ? <Empty description="暂无可用关键词" /> : <div className={select ? 'subscribe-grid' : ''}>
        <div>
          {select && <h3>选择 2 至 5 个关键词 · 已选 {chosen.length} 个</h3>}
          <div className="subscribe-keywords">{keywords}</div>
          {select && <label>服务场景 · 1 至 15 字
            <Input aria-label="服务场景" disabled={busy || unknown} value={scene} status={count > 15 ? 'error' : undefined}
              suffix={count + '/15'} onChange={event => setScene(event.target.value)} />
          </label>}
        </div>
        {select && <aside>
          <h3>{item.title}</h3>
          <p className="subtle">拖拽或聚焦后用 Alt / Option + ↑ ↓ 调整顺序。</p>
          <div aria-live="polite">{chosen.map((field, index) => <button key={field.kid} type="button" className="subscribe-sort" draggable
            disabled={busy || unknown} onDragStart={() => { dragged.current = index }} onDragEnd={() => { dragged.current = null }}
            onDragOver={event => event.preventDefault()} onDrop={event => {
              event.preventDefault()
              if (dragged.current !== null) move(dragged.current, index)
              dragged.current = null
            }} onKeyDown={event => {
              if (event.altKey && ['ArrowUp', 'ArrowDown'].includes(event.key)) {
                event.preventDefault()
                const button = event.currentTarget
                move(index, index + (event.key === 'ArrowUp' ? -1 : 1))
                requestAnimationFrame(() => button.focus())
              }
            }}><HolderOutlined /> {index + 1}. {field.name} {field.example}</button>)}</div>
        </aside>}
      </div>}
    {unknown ? <Alert type="warning" title="添加结果未知，请先刷新我的模板核实。" /> : error && <Alert type="error" title={error} />}
  </Modal>
}

const versions = [
  { value: 'formal', label: '正式版' }, { value: 'trial', label: '体验版' }, { value: 'developer', label: '开发版' },
]

function TestSend({ path, appid, item, close }: EditorProps) {
  const fields = parseTemplateFields(item.content)
  const [recipient, setRecipient] = useState('')
  const [values, setValues] = useState<Record<string, string>>({})
  const [page, setPage] = useState('')
  const [version, setVersion] = useState('formal')
  const [confirm, setConfirm] = useState(false)
  const [accepted, setAccepted] = useState(false)
  const { busy, error, unknown, run } = useWrite()
  const validRecipient = /^[a-zA-Z0-9_-]+$/.test(recipient.trim())
  const valid = validRecipient && fields.length && fields.every(field => values[field.key]?.trim())
  const target = page.trim()
  async function send() {
    const result = await postSubscription<{ accepted: boolean }>(`${path}/test-send`, {
      touser: recipient.trim(), template_id: item.template_id, miniprogram_state: version, lang: 'zh_CN',
      page: target || undefined, data: Object.fromEntries(fields.map(({ key }) => [key, { value: values[key] }])),
    })
    if (result.accepted !== true) throw new Error()
    setAccepted(true)
  }
  if (unknown || accepted) return <Modal {...modal} width={480} title="测试发送" onCancel={close} footer={<Button onClick={close}>关闭</Button>}>
    <Alert type={accepted ? 'success' : 'warning'} showIcon title={accepted ? '微信已受理' : '发送结果未知'}
      description={accepted ? '请在接收人的手机上核实收信情况。' : '请先核实手机收信和操作日志，避免重复发送。'} />
  </Modal>
  return <Modal {...modal} title={confirm ? '确认测试发送' : '测试发送 · ' + item.title} onCancel={() => !busy && close()}
    footer={confirm ? <>
      <Button disabled={busy} onClick={() => setConfirm(false)}>返回修改</Button>
      <Button type="primary" loading={busy} onClick={() => run(send)}>确认发送</Button>
    </> : <><Button onClick={close}>取消</Button><Button type="primary" disabled={!valid} onClick={() => setConfirm(true)}>预览确认</Button></>}>
    {confirm && <Alert type="warning" showIcon title={'将真实发送微信消息，接收人须已订阅。' + (item.type === 2 ? '成功发送会消耗一次订阅机会。' : '')} />}
    <div className="subscribe-grid">
      {confirm ? <div className="subscribe-review">
        <p>发送账号 {appid}</p><p>接收人 {recipient.trim()}</p><p>模板 {item.title}</p><TemplateID id={item.template_id} />
        <p>跳转目标 {versions.find(v => v.value === version)?.label} · {target || '未指定页面'}</p>
      </div> : <div>
        <label>接收人 OpenID
          <Input aria-label="接收人 OpenID" autoComplete="off" placeholder="填写当前小程序下单个用户的 OpenID"
            value={recipient} onChange={event => setRecipient(event.target.value)} />
        </label>
        {recipient && !validRecipient && <Typography.Text type="danger">请填写单个有效的 OpenID</Typography.Text>}
        {fields.map(({ label, key }) => {
          const options = item.enums?.[key]
          const change = (value: string) => setValues({ ...values, [key]: value })
          return <label key={key}>{label} <span className="subtle">{key}</span>
            {options ? <Select aria-label={key} value={values[key]} options={options.map(value => ({ value }))} onChange={change} />
              : <Input aria-label={key} autoComplete="off" value={values[key] ?? ''} onChange={event => change(event.target.value)} />}
          </label>
        })}
        <label>小程序页面（可选）<Input aria-label="小程序页面" autoComplete="off" placeholder="页面路径，可带查询参数" value={page} onChange={event => setPage(event.target.value)} /></label>
        <label>小程序版本<Select aria-label="小程序版本" value={version} onChange={setVersion} options={versions} /></label>
      </div>}
      <aside><h3>{item.title}</h3>
        {fields.map(({ label, key }) => <p key={key}><span className="subtle">{label} </span>{values[key] || '—'}</p>)}
        {!confirm && item.example && <p className="subtle">微信示例<br />{item.example}</p>}
      </aside>
    </div>
    {error && <Alert type="error" title={error} />}
  </Modal>
}
