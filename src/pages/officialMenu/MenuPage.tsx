import { EditOutlined, PlusOutlined, ReloadOutlined } from '@ant-design/icons'
import { Alert, Button, Empty, Modal, Radio, Segmented, Select, Spin } from 'antd'
import { useRef, useState } from 'react'
import { api, errorText } from '../../lib/api'
import { authorizerPath, type WeChatAccount, type WorkspaceDetail } from '../../lib/model'
import type { MenuDraft, MenuLive, MenuOnline, MenuOperation, MenuPending, MenuState, MenuTag } from '../../lib/officialMenu'
import { useRequest } from '../../lib/useRequest'
import { actionLabels, LeaveGuard, MatchDialog, matches, NameDialog, resolution, ruleText } from './MenuDialogs'
import { MenuEditor, type MenuEditorHandle } from './MenuEditor'
import './page.css'

const blank: MenuDraft = { name: '默认菜单', kind: 'default', button: [], version: 0 }
const onlineLabel = (m: MenuOnline) => ruleText(m.matchrule) + ' · ID ' + m.menuid

export function isFrozen(pending?: MenuPending, draft?: MenuDraft) {
  return !!pending && !pending.transferred && (pending.action === 'clear' ||
    (!!draft?.id && pending.draft?.id === draft.id) ||
    (pending.action === 'delete' && pending.old_id === draft?.menuid))
}

export function importOperation(revision: string, target: MenuOnline, kind: MenuDraft['kind'], bound?: MenuDraft): MenuOperation {
  const name = bound?.name ?? (kind === 'default' ? blank.name : onlineLabel(target))
  return { revision, kind, name, menuid: target.menuid, id: bound?.id, version: bound?.version }
}

export function draftView(saved?: MenuDraft, edit?: MenuDraft) {
  return {
    draft: edit ?? saved,
    conflict: !!edit && edit.version !== (saved?.version ?? 0),
  }
}

export function MenuPage({ workspace, account, onReauthorize }: {
  workspace: WorkspaceDetail; account: WeChatAccount; onReauthorize: () => void
}) {
  const path = `${authorizerPath(workspace.tenant_id, account.appid)}/menu` as const
  const can = (key: string) => workspace.role === 'owner' || workspace.permissions.includes(key)
  const manage = can('oa.menu.manage')
  const publish = can('oa.menu.publish')
  const authorized = account.auth_status === 1
  const [state, reload] = useRequest<MenuState>(`${path}/drafts`)
  const [remote, refresh] = useRequest<MenuLive>(authorized ? `${path}/live` : null)
  const [tags, retryTags] = useRequest<{ tags: MenuTag[] }>(authorized && (manage || publish) ? `${path}/tags` : null)
  const [online, setOnline] = useState(false)
  const [selection, select] = useState('')
  const [edit, setEdit] = useState<MenuDraft>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [dialog, setDialog] = useState<'new' | 'rename' | 'match'>()
  const [modal, context] = Modal.useModal()
  const editor = useRef<MenuEditorHandle>(null)
  const loaded = state.status === 'success'
  const drafts = loaded ? state.data.drafts ?? [] : []
  const pending = loaded ? state.data.pending : undefined
  const live = remote.status === 'success' ? remote.data : undefined
  const list = live?.conditionalmenu ?? []
  const main = drafts.find(d => d.kind === 'default')
  const saved = !online && selection ? drafts.find(d => d.id === selection) : main
  const { draft, conflict } = draftView(saved, edit)
  const defaultMenu = online ? !selection : draft?.kind !== 'conditional'
  const menuID = online ? selection : draft?.menuid
  const target = defaultMenu ? live?.menu : list.find(m => m.menuid === menuID)
  const bound = defaultMenu ? main : drafts.find(d => d.menuid === menuID)
  const current: MenuDraft | undefined = online ? target && { ...blank, ...target, kind: defaultMenu ? 'default' : 'conditional' } : draft
  const frozen = isFrozen(pending, online ? bound : draft)
  const importLocked = pending && !pending.transferred && target?.menuid && (pending.old_id === target.menuid ||
    pending.new_id === target.menuid || (pending.action === 'publish' && !pending.before?.includes(target.menuid)))
  const writable = manage && loaded && !online && !frozen
  const published = !!draft && draft.published_version === draft.version
  const unchanged = published && matches(draft, target)
  const noDefault = !defaultMenu && live && !live.menu
  const label = (m: MenuOnline) => (drafts.find(d => d.menuid === m.menuid)?.name ?? '个性化菜单') + ' · ' + onlineLabel(m)
  const options = [{ value: '', label: online && live?.menu?.menuid ? '默认菜单 · ID ' + live.menu.menuid : '默认菜单' },
    ...(online ? list.map(m => ({ value: m.menuid!, label: onlineLabel(m) })) :
      drafts.filter(d => d.kind === 'conditional').map(d => ({ value: d.id!, label: d.name })))]
  if (edit?.kind === 'conditional') {
    const option = options.find(o => o.value === selection)
    if (option) option.label = edit.name
    else options.push({ value: selection, label: edit.name })
  }
  const status = frozen ? '待核对' : edit ? '未保存' : online ? '微信线上 · 只读' :
    published ? !live ? '此版本已发布，待查看线上' : unchanged ? '已发布' : target ? '此版本已发布，线上已变更' : '已下线' : '待发布'
  const accountName = account.nick_name + ' · ' + account.appid
  const confirm = (title: string, content: React.ReactNode, okText: string, danger = false) =>
    modal.confirm({ title, content, centered: true, okText, okButtonProps: { danger }, cancelText: '取消' })

  function change(next: MenuDraft) {
    setEdit(next)
    setMessage('')
    setError('')
  }
  async function switchTo(next: boolean, id = '', after?: () => void) {
    if (edit && !await modal.confirm({ centered: true, title: '放弃未保存的菜单修改？', okText: '放弃修改', cancelText: '继续编辑' })) return
    setEdit(undefined)
    setMessage('')
    setError('')
    select(id)
    setOnline(next)
    after?.()
  }

  async function write(action: 'save' | 'discard' | 'import' | 'publish' | 'remove' | 'resolve', body: MenuOperation, success: string) {
    setBusy(true)
    setMessage('')
    setError('')
    try {
      const result = await api<MenuState>(`${path}/${action}`, { method: 'POST', body })
      if (action === 'save' || action === 'import') {
        select(body.kind === 'conditional' ? body.id ?? result.drafts.at(-1)!.id! : '')
        setOnline(false)
      } else if (action === 'remove' || action === 'discard') select('')
      setEdit(undefined)
      setMessage(success)
    } catch (e) {
      setError(errorText(e))
    } finally {
      reload()
      if (action !== 'save' && action !== 'discard') refresh()
      setBusy(false)
    }
  }

  async function wechat(action: 'publish' | 'remove' | 'resolve') {
    if (action === 'publish') {
      const issue = editor.current?.validate(true)
      if (issue) return setError(issue.message)
    }
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const fresh = await api<MenuLive>(`${path}/live`)
      const { revision, conditionalmenu: menus = [] } = fresh
      const all = <><p>涉及默认菜单和 {menus.length} 套个性化菜单。</p>{menus.map(m => <div key={m.menuid}>{label(m)}</div>)}</>
      if (action === 'resolve' && pending) {
        const { actions, newID, changed } = resolution(pending, fresh)
        let choice = actions[0]
        const lost = pending.before?.filter(id => !menus.some(m => m.menuid === id))
        const transfer = pending.transferred
        if (!await confirm('核对微信操作结果', <>
          <p>{accountName}</p>
          {transfer ? <p>账号已转移。请核实当前线上菜单，解除后不会修改或清理原工作空间的菜单。</p> :
            <p>{pending.draft ? '发布「' + pending.draft.name + '」v' + pending.draft.version : pending.action === 'clear' ? '清空全部线上菜单' : '删除个性化菜单'}
              {pending.old_id && ' · 旧 ID ' + pending.old_id}{(newID || pending.new_id) && ' · 新 ID ' + (newID || pending.new_id)}</p>}
          {changed && <Alert type="warning" title="新版 ID 仍在线，但内容与发布草稿不同或无法识别。请核对线上菜单，确认后将按新版 ID 关联并标记线上已变更。" />}
          {pending.draft?.kind === 'default' && !!lost?.length && <Alert type="warning" title={'以下个性化菜单已消失，确认生效将解除关联：' + lost.join('、')} />}
          <details><summary>查看最新微信线上菜单</summary><pre className="om-data">{JSON.stringify(fresh.manual ?? { 默认菜单: fresh.menu, 个性化菜单: menus }, null, 2)}</pre></details>
          {actions.length > 1 ? <Radio.Group defaultValue={choice} onChange={e => { choice = e.target.value }}
            options={actions.map(value => ({ value, label: actionLabels[value] }))} /> :
            !transfer && choice === 'release' && <p>无法确认操作已生效。请确认微信未执行本次操作后再解除，避免重复发布。</p>}
        </>, transfer ? '确认解除待核对' : actions.length > 1 ? '确认处理' : actionLabels[choice], choice === 'release')) return
        await write(action, { revision, pending_id: pending.id, action: choice }, '已核对处理，微信客户端显示可能延迟。')
      } else if (fresh.revision !== live?.revision) {
        refresh()
        setError('线上菜单已变化，请查看最新内容后重新确认。')
      } else if (action === 'remove') {
        const title = defaultMenu ? '清空全部线上菜单' : '删除这套线上菜单'
        if (!await confirm(title, <><p>{accountName}</p>{defaultMenu ? all : <p>{label(target!)}</p>}
          <p>以上菜单将一并从微信删除，工作空间草稿会保留。</p></>, title, true)) return
        await write(action, { revision, action: defaultMenu ? 'clear' : 'delete', menuid: selection || undefined }, '已下线，草稿已保留。微信客户端显示可能延迟。')
      } else if (action === 'publish' && draft) {
        const missing = !defaultMenu && draft.menuid && !target
        const same = menus.filter(m => m.menuid !== draft.menuid && ruleText(m.matchrule) === ruleText(draft.matchrule))
        if (fresh.manual && !await confirm('替换微信公众平台手工菜单？', <><p>{accountName}</p>原手工菜单将被覆盖，无法通过工作台恢复。</>, '继续发布', true)) return
        if (!await confirm('发布到微信', <>
          <p>{accountName}</p><p>「{draft.name}」 · v{draft.version}</p>
          {defaultMenu ? <><p>{fresh.manual ? '将覆盖手工菜单。' : '将更新微信默认菜单。'}{!!menus.length && '微信可能同时移除个性化菜单，请在发布后核对。'}</p>{all}</> :
            <><p>{ruleText(draft.matchrule)}，发布后将优先匹配。</p>
              {missing ? <p>原 ID {draft.menuid} 已不存在，将按新菜单发布。</p> : target && <p>新建后将删除旧 ID {draft.menuid}。</p>}
              {same.map(m => <div key={m.menuid}>同条件菜单将保留：{label(m)}</div>)}</>}
        </>, missing ? '按新菜单发布' : '确认发布')) return
        await write(action, { revision, id: draft.id, version: draft.version, action: missing ? 'create' : undefined }, '已发布，微信客户端显示可能延迟。')
      }
    } catch (e) { setError(errorText(e)) } finally { setBusy(false) }
  }

  async function importMenu() {
    if (!live || !target) return
    const op = importOperation(live.revision, target, defaultMenu ? 'default' : 'conditional', bound)
    if (!await confirm(bound ? '覆盖已有草稿？' : '从线上建草稿', <p>使用当前线上菜单{bound ? '覆盖' : '创建'}「{op.name}」{bound && ' v' + bound.version}，微信线上不变。</p>,
      bound ? '确认覆盖' : '导入', !!bound)) return
    await write('import', op, '已导入线上菜单。')
  }

  const importButton = manage && loaded && target && !target.unsupported && <Button disabled={busy || frozen || !!importLocked}
    onClick={importMenu}>{bound ? '覆盖已有草稿' : '从线上建草稿'}</Button>
  const close = () => setDialog(undefined)
  return <section className="panel om-page">
    {context}
    {edit && <LeaveGuard />}
    {dialog === 'match' && <MatchDialog path={`${path}/match`} close={close} />}
    {(dialog === 'new' || dialog === 'rename') && <NameDialog close={close} copy={!!main}
      name={dialog === 'rename' ? draft?.name : undefined} submit={(name, copy) => {
        close()
        if (dialog === 'rename' && draft) change({ ...draft, name })
        else {
          select('new')
          change({ name, kind: 'conditional', version: 0, button: copy && main ? main.button : [] })
        }
      }} />}
    <div className="om-toolbar">
      <Segmented disabled={busy} options={['工作空间草稿', '微信线上']} value={online ? '微信线上' : '工作空间草稿'}
        onChange={() => switchTo(!online, defaultMenu ? '' : online ? bound?.id : target?.menuid)} />
      <Select aria-label="切换菜单" popupMatchSelectWidth={false} options={options} disabled={busy}
        value={selection} onChange={id => switchTo(online, id)} />
      {writable && !defaultMenu && <Button type="text" aria-label="修改内部名称" icon={<EditOutlined />} disabled={busy} onClick={() => setDialog('rename')} />}
      {!online && manage && loaded && pending?.action !== 'clear' && <Button type="link" icon={<PlusOutlined />} disabled={busy}
        onClick={() => switchTo(false, '', () => setDialog('new'))}>新建个性化菜单</Button>}
      <div className="om-end" />
      {(publish || manage) && <Button disabled={!live || busy} onClick={() => setDialog('match')}>测试匹配</Button>}
      {online ? <><Button disabled={!authorized || busy} icon={<ReloadOutlined />} onClick={refresh}>刷新</Button>{importButton}</> : <>
        {writable && draft && <Button disabled={busy || !edit || conflict} onClick={() => {
          const issue = editor.current?.validate(false)
          if (issue) return setError(issue.message)
          void write('save', draft, '已保存草稿。')
        }}>保存草稿</Button>}
        {publish && draft && <Button type="primary" disabled={busy || !!edit || !!pending || !loaded || !live || !!noDefault || unchanged}
          onClick={() => wechat('publish')}>发布到微信</Button>}
      </>}
    </div>
    {state.status === 'error' && <Alert type="error" title={'草稿读取失败 · ' + errorText(state.error)} action={<Button onClick={reload}>重试</Button>} />}
    {(!authorized || remote.status === 'error') && <Alert type="warning"
      title={(!authorized ? '账号授权已失效' : remote.status === 'error' ? '微信线上读取失败 · ' + errorText(remote.error) : '') +
        (can('authorizer.authorize') ? '' : '。如需重新授权，请联系管理员。')}
      action={<>{authorized && <Button onClick={refresh}>重试</Button>}{can('authorizer.authorize') && <Button onClick={onReauthorize}>重新授权</Button>}</>} />}
    {!defaultMenu && tags.status === 'error' && <Alert type="warning" title={'无法读取粉丝标签 · ' + errorText(tags.error)}
      action={<Button onClick={retryTags}>重试</Button>} />}
    {loaded && !online && !selection && !main && !!live?.manual && <Alert type="info" title="微信公众平台已有手工菜单，可切换至微信线上查看，暂不支持导入。" />}
    {loaded && conflict && <Alert type="warning" title="其他成员已更新或删除该草稿。本次输入仍保留，重载草稿可查看最新版本。" />}
    {pending && <Alert type="warning" title={'微信操作待核对，已暂停线上写入。' + (pending.transferred ? '账号已转移，需核实当前线上菜单。' : '') +
      (pending.old_id ? ' 旧 ID ' + pending.old_id : '') + (pending.new_id ? ' 新 ID ' + pending.new_id : '')}
      action={publish && <Button disabled={busy || !authorized || !!edit} onClick={() => wechat('resolve')}>核对结果</Button>} />}
    {online && (live?.manual || target?.unsupported) ? <div className="om-blank">
      {live?.manual ? '微信公众平台手工菜单' : '含暂不支持的配置'}，仅可查看，无法导入。
      <pre className="om-data">{JSON.stringify(live?.manual ?? target, null, 2)}</pre>
    </div> : current ? <MenuEditor key={String(online) + selection} ref={editor} draft={current}
      readOnly={!writable || busy} onChange={change} workspace={workspace} account={account}
      tags={tags.status === 'success' ? tags.data.tags : undefined} source={online ? '微信线上' : '工作空间草稿'} /> :
      <div className="om-blank">{online ? live ? <Empty description={selection ? '该线上菜单已下线' : '暂无线上菜单'} /> :
        authorized && remote.status === 'loading' && <Spin /> : !loaded ? state.status === 'loading' && <Spin /> :
        <Empty description={selection ? '该草稿已删除，请切换菜单' : '暂无菜单草稿'}>{writable && !selection && <><Button disabled={busy} type="primary" onClick={() => change(blank)}>从空白创建</Button> {importButton}</>}</Empty>}</div>}
    <div className="om-footer">
      <div role="status">{current && <>{status}{!online && draft?.updated_at && ' · v' + draft.version + ' · ' + draft.updated_by + ' · ' + new Date(draft.updated_at).toLocaleString('zh-CN')} </>}
        {!online && noDefault && '请先发布默认菜单。'}
        {busy ? '处理中…' : message}
        {error && <span role="alert">{error}</span>}
      </div>
      <div className="om-end" />
      {!online && <Button type="text" icon={<ReloadOutlined />} disabled={busy} onClick={() => switchTo(false, selection === 'new' ? '' : selection, reload)}>重载草稿</Button>}
      {writable && draft?.id && <Button type="link" danger disabled={busy || conflict} onClick={async () => {
        if (await confirm('删除草稿？', '将删除「' + draft.name + '」v' + draft.version + ' 和未保存的修改，微信线上不变。', '删除草稿', true))
          await write('discard', { id: draft.id, version: draft.version }, '草稿已删除。')
      }}>删除草稿</Button>}
      {online && target && publish && <Button type="link" danger disabled={busy || !!pending || !loaded} onClick={() => wechat('remove')}>
        {defaultMenu ? '清空全部线上菜单' : '删除这套线上菜单'}</Button>}
    </div>
  </section>
}
