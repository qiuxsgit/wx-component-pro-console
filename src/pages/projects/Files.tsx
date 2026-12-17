import { FileImageOutlined, FileTextOutlined, FolderOutlined } from '@ant-design/icons'
import { Alert, Button, Empty, Flex, Form, Input, Modal, Segmented, Space, Tree, Typography, type TreeDataNode } from 'antd'
import DOMPurify from 'dompurify'
import { marked } from 'marked'
import { useCallback, useEffect, useRef, useState, type Key } from 'react'
import { focusFormError } from '../../lib/accountForms'
import { api, ApiError, errorText } from '../../lib/api'
import { matchesTree, moveError, nodesPath, projectPath, saveNode, type NodeFields, type Project, type ProjectNode } from '../../lib/projects'
import { useRequest } from '../../lib/useRequest'
import { Loading, RequestError } from '../../ui'
import './projects.css'

export function Markdown({ text }: { text: string }) {
  const html = DOMPurify.sanitize(marked.parse(text, { async: false }), {
    ALLOWED_TAGS: ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'br', 'hr', 'strong', 'em', 'del', 'ul', 'ol', 'li',
      'blockquote', 'pre', 'code', 'table', 'thead', 'tr', 'th', 'td', 'tbody', 'a'],
    ALLOWED_ATTR: ['href', 'title'],
  })
  return <article className="project-markdown" dangerouslySetInnerHTML={{ __html: html }} />
}

export function deleteImpact(nodes: ProjectNode[], node: ProjectNode) {
  if (node.kind !== 'dir') return '所有成员都将无法再访问此文件。'
  const dirs = new Set([node.id])
  let files = 0
  for (const id of dirs) {
    for (const child of nodes) {
      if (child.parent_id !== id) continue
      if (child.kind === 'dir') dirs.add(child.id)
      else files++
    }
  }
  return `同时删除其中的 ${dirs.size - 1} 个子目录和 ${files} 个文件，所有成员都将无法再访问这些资料。`
}

export async function uploadFields(file: File): Promise<Omit<NodeFields, 'parent_id'>> {
  const text = /\.(md|txt)$/i.test(file.name)
  if (!text && !/\.(jpe?g|png)$/i.test(file.name)) throw new Error('请选择 Markdown、TXT、JPG 或 PNG 文件。')
  if (file.size > (text ? 1 : 10) * 1024 * 1024) throw new Error(text ? '文本不能超过 1 MB。' : '图片不能超过 10 MB。')
  const content = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('无法读取文件，请重新选择。'))
    if (text) reader.readAsText(file)
    else reader.readAsDataURL(file)
  })
  return text ? { name: file.name, kind: 'text', text: content } :
    { name: file.name, kind: 'image', image: content.split(',')[1] }
}

function downloadURL(file: NodeFields) {
  if (file.kind === 'text') return 'data:text/plain;charset=utf-8,' + encodeURIComponent(file.text ?? '')
  return `data:image/${/\.png$/i.test(file.name) ? 'png' : 'jpeg'};base64,${file.image}`
}

function Preview({ file }: { file: NodeFields }) {
  if (file.kind === 'image') return <img className="project-image" alt={file.name} src={downloadURL(file)} />
  return /\.md$/i.test(file.name) ? <Markdown text={file.text ?? ''} /> : <pre className="project-text">{file.text}</pre>
}

type Action =
  | { kind: 'create'; node: NodeFields }
  | { kind: 'rename' | 'edit' | 'delete'; node: ProjectNode }
  | { kind: 'replace'; node: NodeFields }

const titles = { create: '新建资料', rename: '重命名', edit: '编辑文本', delete: '删除资料', replace: '替换图片' }

function FileDialog({ tid, project, action, nodes, close, saved }: {
  tid: string; project: Project; action: Action; nodes: ProjectNode[]
  close: () => void; saved: (id: string) => void
}) {
  const [form] = Form.useForm<{ name: string; text?: string }>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState(false)
  const { node, kind } = action
  const remove = kind === 'delete'
  const content = kind === 'edit' || kind === 'create' || kind === 'replace'
  const text = content && node.kind === 'text'
  const path = projectPath(project, nodes, node.id ?? node.parent_id)
  const name = Form.useWatch('name', form) ?? node.name
  const draft = Form.useWatch('text', form) ?? node.text ?? ''

  async function save(fields: { name: string; text?: string }) {
    if (busy) return
    setError('')
    setBusy(true)
    try {
      if (remove) {
        await api(`${nodesPath(tid, project.id)}/${node.id}?version=${node.version}`, { method: 'DELETE' })
        saved(node.parent_id)
      } else {
        const result = await saveNode(tid, project.id, { id: node.id, version: node.version, parent_id: node.parent_id,
          kind: node.kind, name: fields.name, text: fields.text, image: content ? node.image : undefined })
        saved(result.id)
      }
    } catch (e) {
      setError(e instanceof ApiError && e.code === 409 ? '名称重复或资料已被更新。请更换名称，或保留当前内容并刷新核对版本。' : errorText(e))
    } finally { setBusy(false) }
  }

  return <Modal centered open width={text ? 860 : 520} title={titles[kind]} confirmLoading={busy}
    onCancel={() => !busy && close()} mask={{ closable: false }} okButtonProps={{ danger: remove }}
    okText={remove ? '删除' : '保存'} cancelText="取消" onOk={() => form.submit()}>
    <Form form={form} layout="vertical" initialValues={{ name: node.name, text: node.text }} disabled={busy}
      onFinishFailed={({ errorFields }) => focusFormError(form, errorFields[0].name)} onFinish={save}>
      {remove ? <p>确定删除「{path}」？{deleteImpact(nodes, action.node)}此操作无法撤销。</p> : <>
        <p className="subtle">{kind === 'create' ? '保存位置' : '当前位置'} · {path}</p>
        <Form.Item name="name" label={node.kind === 'dir' ? '目录名称' : '文件名'} rules={[
          { required: true, whitespace: true, message: '请输入名称' },
          { validator: async (_, value: string) => {
            if (!value) return
            if (/[/\\]|^\.{1,2}$|^\s|\s$/.test(value)) throw new Error('请去掉路径分隔符、首尾空格，或更换名称')
            if (node.kind === 'text' && !/\.(txt|md)$/i.test(value)) throw new Error('请使用 .md 或 .txt 扩展名')
            if (node.kind === 'image' && !value.toLowerCase().endsWith(node.name.toLowerCase().slice(node.name.lastIndexOf('.')))) throw new Error('请保留原图片扩展名')
            if (nodes.some(n => n.id !== node.id && n.parent_id === node.parent_id && n.name === value)) throw new Error('当前目录有同名资料，请更换名称')
          } },
        ]}><Input maxLength={128} placeholder={node.kind === 'text' ? '例如 登录改造.md 或 说明.txt' : undefined} /></Form.Item>
        {text && <>
          <Flex justify="space-between"><Segmented value={preview ? '预览' : '编辑'} options={['编辑', '预览']} onChange={v => setPreview(v === '预览')} />
            <Typography.Text copyable={{ text: draft }}>复制正文</Typography.Text></Flex>
          <Form.Item name="text" hidden={preview} style={{ marginTop: 8 }}>
            <Input.TextArea aria-label="正文" style={{ height: '45vh' }} />
          </Form.Item>
          {preview && <div className="project-draft"><Preview file={{ ...node, name, text: draft }} /></div>}
        </>}
        {content && node.kind === 'image' && <Preview file={node} />}
      </>}
      <div className="profile-feedback" aria-live="polite">{error && <Alert type="error" title={error} showIcon />}</div>
    </Form>
  </Modal>
}

function treeData(project: Project, nodes: ProjectNode[]) {
  const root: TreeDataNode = { key: '0', title: project.name, icon: <FolderOutlined />, children: [] }
  const tree = new Map<string, TreeDataNode>([['0', root]])
  for (const node of nodes) {
    tree.set(node.id, {
      key: node.id, title: node.name, isLeaf: node.kind !== 'dir', children: [],
      icon: node.kind === 'dir' ? <FolderOutlined /> : node.kind === 'text' ? <FileTextOutlined /> : <FileImageOutlined />,
    })
  }
  for (const node of nodes) tree.get(node.parent_id)!.children!.push(tree.get(node.id)!)
  return [root]
}

export function Files({ project, tid, editable }: { project: Project; tid: string; editable: boolean }) {
  const path = nodesPath(tid, project.id)
  const [result, reload] = useRequest<{ items: ProjectNode[] }>(path)
  const nodes = result.status === 'success' ? result.data.items : []
  const [search, setSearch] = useState('')
  const [keyword, setKeyword] = useState('')
  const [matches, retrySearch] = useRequest<{ items: ProjectNode[] }>(keyword ? nodesPath(tid, project.id, keyword) : null)
  const [selected, setSelected] = useState('0')
  const [expanded, setExpanded] = useState<Key[]>(['0'])
  const [action, setAction] = useState<Action>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const dragging = useRef<ProjectNode | undefined>(undefined)
  const input = useRef<HTMLInputElement>(null)
  const replacement = useRef<HTMLInputElement>(null)
  const node = nodes.find(n => n.id === selected)
  const [detail, retry] = useRequest<ProjectNode>(node && node.kind !== 'dir' ? `${path}/${node.id}` : null, { revision: node?.version })
  const stale = result.status === 'success' && (
    (detail.status === 'success' && !matchesTree(nodes, [detail.data])) ||
    (keyword && matches.status === 'success' && !matchesTree(nodes, matches.data.items))
  )
  const file = detail.status === 'success' && !stale ? detail.data : undefined
  const active = node?.kind === 'dir' ? node : file
  const parent = node?.kind === 'dir' ? node.id : node?.parent_id ?? '0'
  const location = projectPath(project, nodes, selected)
  const ready = result.status === 'success' && !busy

  function select(id: string) {
    setSelected(id)
    setError('')
  }
  function saved(id: string, folder = parent) {
    select(id)
    setAction(undefined)
    setSearch('')
    setKeyword('')
    setExpanded(keys => [...new Set([...keys, folder])])
    reload()
  }
  async function move(id: string, target: string) {
    const source = nodes.find(n => n.id === id)
    if (!source || source.parent_id === target || busy) return
    const warning = moveError(nodes, source, target)
    if (warning) return setError(warning)
    setBusy(true)
    try {
      await saveNode(tid, project.id, { ...source, parent_id: target })
      saved(id, target)
    } catch (e) { setError(errorText(e)) } finally { setBusy(false) }
  }
  const upload = useCallback(async (item: File, replace?: ProjectNode) => {
    setBusy(true)
    setError('')
    try {
      const data = await uploadFields(item)
      if (replace) {
        if (data.kind !== 'image') return setError('请选择 JPG 或 PNG 图片。')
        const name = replace.name.replace(/\.[^.]+$/, data.name.slice(data.name.lastIndexOf('.')))
        setAction({ kind: 'replace', node: { ...replace, name, image: data.image } })
      } else setAction({ kind: 'create', node: { ...data, parent_id: parent } })
    } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }, [parent])
  useEffect(() => {
    if (!editable || !ready || action) return
    function paste(event: ClipboardEvent) {
      const item = event.clipboardData?.files[0]
      if (!item?.type.startsWith('image/') || document.querySelector('[role="dialog"]')) return
      event.preventDefault()
      void upload(item)
    }
    document.addEventListener('paste', paste)
    return () => document.removeEventListener('paste', paste)
  }, [editable, ready, action, upload])

  function refresh() {
    reload()
    retrySearch()
  }
  if (stale) return <Alert type="warning" showIcon title="项目资料已更新，请刷新目录后再操作。"
    action={<Button onClick={refresh}>刷新目录</Button>} />

  return <section className="project-files">
    <aside className="panel">
      <Input.Search placeholder="搜索文件名和正文" allowClear value={search} onChange={event => setSearch(event.target.value)}
        onSearch={value => { setKeyword(value.trim()); refresh() }} />
      {editable && <Flex gap={8}>
        <Button disabled={!ready} onClick={() => setAction({ kind: 'create', node: { name: '', parent_id: parent, kind: 'dir' } })}>新建目录</Button>
        <Button disabled={!ready} onClick={() => setAction({ kind: 'create', node: { name: '', parent_id: parent, kind: 'text' } })}>新建文本</Button>
        <Button type="primary" disabled={!ready} onClick={() => input.current?.click()}>上传</Button>
        <input hidden type="file" accept=".txt,.md,.png,.jpg,.jpeg" ref={input} onChange={event => {
          const item = event.target.files?.[0]
          if (item) void upload(item)
          event.target.value = ''
        }} />
      </Flex>}
      {result.status === 'error' ? <RequestError error={result.error} retry={reload} /> : result.status === 'loading' ? <Loading /> :
        keyword ? <>
          <Button size="small" type="link" onClick={() => { setSearch(''); setKeyword('') }}>返回目录</Button>
          {matches.status === 'error' ? <RequestError error={matches.error} retry={retrySearch} /> : matches.status === 'loading' ? <Loading /> :
            matches.data.items.length ? matches.data.items.map(n =>
              <Button key={n.id} className="project-match" type={n.id === selected ? 'primary' : 'text'} onClick={() => select(n.id)}>
                {projectPath(project, nodes, n.id)}
              </Button>) : <Empty description="没有匹配的资料" />}
        </> :
        <Tree blockNode showIcon treeData={treeData(project, nodes)} expandedKeys={expanded} onExpand={setExpanded}
          selectedKeys={[selected]} onSelect={(_, info) => select(String(info.node.key))}
          draggable={editable && { nodeDraggable: n => n.key !== '0' }}
          allowDrop={({ dropPosition }) => dropPosition === 0}
          onDragStart={({ node }) => { dragging.current = nodes.find(n => n.id === node.key) }}
          onDragEnter={({ node: target }) => {
            if (dragging.current) setError(moveError(nodes, dragging.current, String(target.key)))
          }}
          onDrop={({ dragNode, node: target }) => void move(String(dragNode.key), String(target.key))} />}
      {editable && <span className="subtle">拖到目录上可移动资料，不能移入自身或子目录。支持粘贴 JPG、PNG 图片。</span>}
    </aside>
    <div className="panel project-reader">
      <Flex gap={8} vertical>
        <Typography.Text copyable={{ text: location, tooltips: ['复制路径', '已复制'] }}>路径 · {location}</Typography.Text>
        <Typography.Text copyable={{ text: '@' + location, tooltips: ['复制引用', '已复制'] }}>引用 · @{location}</Typography.Text>
        <Space wrap>
          {file && <Button href={downloadURL(file)} download={file.name}>下载</Button>}
          {editable && file?.kind === 'text' && <Button type="primary" onClick={() => setAction({ kind: 'edit', node: file })}>编辑文本</Button>}
          {editable && file?.kind === 'image' && <>
            <Button disabled={busy} onClick={() => replacement.current?.click()}>替换图片</Button>
            <input hidden type="file" accept=".jpg,.jpeg,.png" ref={replacement} onChange={event => {
              const item = event.target.files?.[0]
              if (item) void upload(item, file)
              event.target.value = ''
            }} />
          </>}
          {editable && active && <>
            <Button onClick={() => setAction({ kind: 'rename', node: active })}>重命名</Button>
            <Button danger onClick={() => setAction({ kind: 'delete', node: active })}>删除</Button>
          </>}
        </Space>
      </Flex>
      <div className="profile-feedback" aria-live="polite">{error && <Alert type="error" showIcon title={error} />}</div>
      {!node || node.kind === 'dir' ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE}
        description={nodes.length ? '从左侧选择文件查看内容' : '项目中还没有资料'} /> :
        detail.status === 'error' ? <RequestError error={detail.error} retry={retry} /> :
          file ? <Preview file={file} /> : <Loading />}
    </div>
    {action && <FileDialog tid={tid} project={project} action={action} nodes={nodes} close={() => setAction(undefined)} saved={saved} />}
  </section>
}
