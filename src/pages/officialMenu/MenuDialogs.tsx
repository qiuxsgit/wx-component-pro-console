import { Alert, Input, Modal, Radio } from 'antd'
import { groups } from './ActionFields'
import { useState } from 'react'
import { useBeforeUnload, useBlocker } from 'react-router-dom'
import { api, errorText, type ApiPath } from '../../lib/api'
import type { MenuButton, MenuDraft, MenuLive, MenuOnline, MenuPending, MenuRule } from '../../lib/officialMenu'

export function LeaveGuard() {
  const blocker = useBlocker(true)
  useBeforeUnload(event => {
    event.preventDefault()
    event.returnValue = true
  })
  return <Modal centered open={blocker.state === 'blocked'} title="放弃未保存的菜单修改？"
    okText="放弃并离开" cancelText="继续编辑" onCancel={blocker.reset} onOk={blocker.proceed}>
    离开后，本次未保存的修改将丢失。
  </Modal>
}

export function NameDialog({ name, copy, close, submit }: {
  name?: string; copy: boolean; close: () => void; submit: (name: string, duplicate: boolean) => void
}) {
  const [text, setText] = useState(name ?? '')
  const [duplicate, setDuplicate] = useState(false)
  const ok = () => text.trim() && submit(text.trim(), duplicate)
  return <Modal centered open title={name ? '修改内部名称' : '新建个性化菜单'} onCancel={close}
    okButtonProps={{ disabled: !text.trim() }} onOk={ok}>
    <Input autoFocus aria-label="内部名称" placeholder="内部名称，仅工作空间可见" value={text}
      onChange={e => setText(e.target.value)} onPressEnter={ok} />
    {!name && <p><Radio.Group value={duplicate} onChange={e => setDuplicate(e.target.value)}>
      <Radio value={false}>从空白创建</Radio><Radio disabled={!copy} value={true}>复制默认草稿</Radio>
    </Radio.Group></p>}
  </Modal>
}

const labels = Object.fromEntries(groups.flatMap(([group, actions]) => actions.map(([type, name]) => [type, group + name])))

export function MatchResult({ button }: { button: MenuButton[] }) {
  return <ol className="om-result">{button.map((b, index) => <li key={index}>
    <strong>{b.name}</strong>
    {b.sub_button?.length ? <MatchResult button={b.sub_button} /> :
      <div>{b.type && (labels[b.type] ?? b.type)} · {[b.appid, b.pagepath, b.url, b.key, b.media_id, b.article_id].filter(Boolean).join(' · ')}</div>}
  </li>)}</ol>
}

export function MatchDialog({ path, close }: { path: ApiPath; close: () => void }) {
  const [id, setId] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<MenuButton[]>()
  async function match() {
    if (busy || !id.trim()) return
    setBusy(true)
    setError('')
    setResult(undefined)
    try {
      const data = await api<{button: MenuButton[]}>(path, { method: 'POST', body: { user_id: id.trim() } })
      setResult(data.button ?? [])
    } catch (e) { setError(errorText(e)) } finally { setBusy(false) }
  }
  return <Modal centered open title="测试匹配" okText="查询线上菜单" okButtonProps={{ disabled: !id.trim() }}
    onCancel={close} confirmLoading={busy} onOk={match}>
    <Input autoFocus autoComplete="off" aria-label="粉丝 OpenID" placeholder="输入当前账号的粉丝 OpenID" disabled={busy}
      value={id} onChange={e => { setId(e.target.value); setResult(undefined) }} onPressEnter={match} />
    {error && <Alert type="error" title={error} />}
    {result && <div className="om-data">{result.length ? <MatchResult button={result} /> : '未匹配到菜单'}</div>}
  </Modal>
}

export function ruleText(rule: MenuRule = {}) {
  const client = ['', 'iOS', 'Android', '其他'][Number(rule.client_platform_type)]
  return [rule.tag_id && '标签 ' + rule.tag_id, client].filter(Boolean).join(' · ') || '不限'
}

export function matches(draft: MenuDraft, online?: MenuOnline) {
  return !!online && !online.unsupported && JSON.stringify(draft.button) === JSON.stringify(online.button)
    && draft.matchrule?.tag_id === online.matchrule?.tag_id
    && draft.matchrule?.client_platform_type === online.matchrule?.client_platform_type
}

export const actionLabels = {
  keep: '关联新版并保留两套', cleanup: '关联新版并删除旧版', verify: '确认已生效并更新关联', release: '确认未生效并解除待核对',
}

export function resolution(p: MenuPending, live: MenuLive): { actions: (keyof typeof actionLabels)[]; newID?: string; changed?: boolean } {
  if (p.transferred) return { actions: ['release'] }
  const list = live.conditionalmenu ?? []
  const old = p.old_id && list.some(m => m.menuid === p.old_id)
  let verified = false
  if (p.action === 'clear') verified = !live.menu && !live.manual
  else if (p.action === 'delete') verified = !old
  else if (p.draft?.kind === 'default') verified = matches(p.draft, live.menu)
  else if (p.draft) {
    const draft = p.draft
    const candidates = list.filter(m => m.menuid && (p.new_id ? m.menuid === p.new_id : !p.before?.includes(m.menuid) && matches(draft, m)))
    if (candidates.length === 1) return { newID: candidates[0].menuid, changed: !matches(draft, candidates[0]) || undefined, actions: old ? ['keep', 'cleanup'] : ['verify'] }
  }
  return { actions: [verified ? 'verify' : 'release'] }
}
