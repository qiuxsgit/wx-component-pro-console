import { MobileOutlined, PlusOutlined, TagOutlined } from '@ant-design/icons'
import { Button, Input, Modal, Select } from 'antd'
import { useImperativeHandle, useRef, useState, type Ref } from 'react'
import type { WeChatAccount, WorkspaceDetail } from '../../lib/model'
import {
  menuAt, menuBytes, validateMenu, type MenuButton, type MenuDraft, type MenuError,
  type MenuPath, type MenuRule, type MenuTag,
} from '../../lib/officialMenu'
import { ActionFields } from './ActionFields'
import { MenuPreview } from './MenuPreview'
import { MenuTree } from './MenuTree'
import './menu.css'

function Rules({ rule, tags, update, readOnly }: {
  rule: MenuRule; tags?: MenuTag[]; update: (rule: MenuRule) => void; readOnly: boolean
}) {
  const { tag_id: tag, client_platform_type: client } = rule
  const hint = tag && client ? '需同时满足两项' : tag || client ? '已选 1 项' : '发布前请至少选择一项'
  const options = tags?.map(t => ({ value: t.id, label: t.name })) ?? []
  if (tag && !options.some(t => t.value === tag)) options.push({ value: tag, label: 'ID ' + tag })
  const all = { value: '', label: '不限' }
  return <div className="om-rules">
    <div className="om-bar">匹配条件<small className={!tag && !client ? 'om-warning' : ''}>{hint}</small></div>
    <div className="om-picks">
      <div data-field="tag_id" className={tag ? 'om-set' : ''}>粉丝标签
        {tags?.length || readOnly ? <Select aria-label="粉丝标签" prefix={<TagOutlined />} disabled={readOnly} suffixIcon={readOnly ? null : undefined}
          options={[all, ...options]} value={tag ?? ''} onChange={tag_id => update({ ...rule, tag_id })} /> :
          <Input aria-label="粉丝标签" prefix={<TagOutlined />} value={tag ?? ''} placeholder="不限" allowClear onChange={e => update({ ...rule, tag_id: e.target.value })} />}
      </div>
      <div className={client ? 'om-set' : ''}>客户端
        <Select aria-label="客户端" prefix={<MobileOutlined />} disabled={readOnly} suffixIcon={readOnly ? null : undefined}
          options={[all, ...['iOS', 'Android', '其他'].map((label, i) => ({ label, value: String(i + 1) }))]}
          value={client ?? ''} onChange={client_platform_type => update({ ...rule, client_platform_type })} />
      </div>
    </div>
    {!tags?.length && !readOnly && <small>暂无可选标签，可手填标签 ID 或只选客户端。</small>}
  </div>
}

export interface MenuEditorHandle { validate: (publish: boolean) => MenuError | undefined }
export function MenuEditor({ ref, draft, readOnly, onChange, workspace, account, tags, source }: {
  ref?: Ref<MenuEditorHandle>; draft: MenuDraft; readOnly: boolean; onChange: (draft: MenuDraft) => void
  workspace: WorkspaceDetail; account: WeChatAccount; tags?: MenuTag[]; source?: string
}) {
  const root = useRef<HTMLDivElement>(null)
  const [modal, context] = Modal.useModal()
  const [selected, setSelected] = useState<MenuPath>([0])
  const [error, setError] = useState<MenuError>()
  const { button } = draft
  const [i, j] = selected
  const item = menuAt(button, selected)
  const limit = j === undefined ? 16 : 60
  const bytes = menuBytes(item?.name)
  function focus(field: string, shake = false) {
    requestAnimationFrame(() => {
      const box = root.current?.querySelector<HTMLElement>('[data-field="' + field + '"]')
      const target = box?.querySelector('input') ?? box?.querySelector('button') ?? box
      target?.focus()
      if (shake && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        box?.animate([0, -4, 4, -2, 0].map(x => ({ transform: 'translateX(' + x + 'px)' })), 240)
      }
    })
  }
  useImperativeHandle(ref, () => ({
    validate(publish) {
      const issue = validateMenu(draft, publish)
      setError(issue)
      if (issue?.path) setSelected(issue.path)
      if (issue) focus(issue.field, true)
      return issue
    },
  }))
  function select(path: MenuPath) {
    setSelected(path)
    setError(undefined)
  }
  function update(next: MenuButton[], path: MenuPath) {
    select(path)
    onChange({ ...draft, button: next })
  }
  function replace(index: number, node: MenuButton, path = selected) {
    update(button.map((b, k) => k === index ? node : b), path)
  }
  function children(index: number, list: MenuButton[], path: MenuPath) {
    replace(index, { name: button[index].name, sub_button: list }, path)
  }
  function edit(next: MenuButton) {
    if (j === undefined) replace(i, next)
    else children(i, button[i].sub_button!.map((b, k) => k === j ? next : b), selected)
  }
  function add(index?: number) {
    if (index === undefined) {
      update([...button, { name: '' }], [button.length])
      focus('name')
      return
    }
    const parent = button[index]
    const list = parent.sub_button ?? []
    const append = () => children(index, [...list, { name: '' }], [index, list.length])
    if (!parent.type) {
      append()
      focus('name')
      return
    }
    let confirmed = false
    modal.confirm({ centered: true, title: '添加子菜单？', content: '添加后将清除当前菜单的点击动作和相关配置。',
      okText: '添加子菜单', onOk() { confirmed = true; append() },
      afterClose() { if (confirmed) focus('name') } })
  }
  function remove() {
    const count = item?.sub_button?.length
    const list = button[i].sub_button ?? []
    modal.confirm({ centered: true, title: '删除「' + (item?.name || '未命名菜单') + '」？',
      content: count ? '将同时删除 ' + count + ' 个子菜单。' : j !== undefined && list.length === 1 ? '删除后需重新设置一级菜单的点击动作。' : '删除后将移除该菜单的配置。',
      okText: '删除', okButtonProps: { danger: true }, onOk() {
        if (j === undefined) update(button.filter((_, k) => k !== i), [Math.max(0, i - 1)])
        else children(i, list.filter((_, k) => k !== j), [i])
      } })
  }
  return <div className="om-editor" ref={root}>
    {context}
    <MenuTree {...{ button, selected, select, readOnly, add, update }} />
    <div><div className="om-fields">
      {draft.kind === 'conditional' && <Rules rule={draft.matchrule ?? {}} tags={tags} readOnly={readOnly}
        update={matchrule => { setError(undefined); onChange({ ...draft, matchrule }) }} />}
      {item ? <>
        <div className="om-bar">{j === undefined ? '一级菜单' : '子菜单'}设置
          {!readOnly && <Button type="link" danger size="small" onClick={remove}>删除</Button>}
        </div>
        <div className="om-label">菜单名称<small className={bytes > limit ? 'om-error' : ''}>{bytes} / {limit} 字节</small></div>
        <Input data-field="name" aria-label="菜单名称" value={item.name} readOnly={readOnly} status={bytes > limit ? 'error' : undefined}
          onChange={e => edit({ ...item, name: e.target.value })} />
        {item.sub_button?.length ? <p>点击该菜单将展开子菜单。</p> : <>
          <ActionFields item={item} update={edit} readOnly={readOnly} tenant={workspace.tenant_id} appid={account.appid} />
          {!readOnly && j === undefined && <Button type="link" icon={<PlusOutlined />} onClick={() => add(i)}>添加子菜单</Button>}
        </>}
      </> : <p>暂无菜单{!readOnly && '，请在左侧添加一级菜单。'}</p>}
      <div role="alert" className="om-error">{error?.message}</div>
    </div></div>
    <MenuPreview {...{ button, selected, select, source }} name={account.nick_name || account.appid} />
  </div>
}
