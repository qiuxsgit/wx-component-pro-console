import { useState } from 'react'
import { Alert, Button, Descriptions, Input, Modal, Segmented, Select, Space, Typography } from 'antd'
import { accountType, checkedTime, members, sourceLabels, type BindingAction, type OpenAccountsData, type OpenGroup } from '../lib/openAccounts'
import { emailAccounts, OpenAccountEmail } from './OpenAccountEmail'

export type AccountDialog =
  | { kind: 'create' | 'bind'; appid?: string; openID?: string }
  | { kind: 'detail' | 'rename' | 'email'; openID: string }
  | { kind: 'delete'; id: string; openID: string }
  | { kind: 'created' | 'unbind'; openID: string; appid: string }

interface Props {
  dialog: AccountDialog
  data: OpenAccountsData
  owner: boolean
  busy: boolean
  show: (dialog?: AccountDialog) => void
  change: (appid: string, input: BindingAction) => void
  remove: (group: OpenGroup) => void
  rename: (group: OpenGroup, name: string) => void
}

export function OpenAccountModal({ dialog, data, owner, busy, show, change, rename, remove }: Props) {
  const { kind } = dialog
  const { groups, accounts } = data
  const group = groups.find(g => g.open_appid === dialog.openID)
  const [appid, setAppid] = useState('appid' in dialog ? dialog.appid : undefined)
  const [name, setName] = useState(kind === 'rename' ? group?.name || '' : '')
  const [manual, setManual] = useState(!groups.length)
  const [target, setTarget] = useState(dialog.openID)
  const [text, setText] = useState('')
  const [guide, setGuide] = useState(false)
  const [review, setReview] = useState(false)
  const account = accounts.find(a => a.appid === appid)
  const close = () => { if (!busy) show() }
  const common = { open: true, centered: true, width: 560, onCancel: close, cancelText: '取消', confirmLoading: busy }
  const nameField = <label>本地名称{kind === 'create' && '（选填）'}
    <Input value={name} maxLength={128} onChange={e => setName(e.target.value)} placeholder="例如，会员中心" />
    <span className="subtle">仅在当前工作空间显示。</span></label>

  if (kind === 'email' || guide) {
    if (!group) return null
    const choices = account ? [account, ...accounts.filter(a => a !== account)] : accounts
    return <OpenAccountEmail group={group} accounts={choices} onClose={guide ? () => setGuide(false) : close} />
  }
  if (kind === 'detail' || kind === 'created') {
    if (!group) return null
    const rows = members(group, accounts)
    const first = kind === 'created' ? rows.find(a => a.appid === appid) : undefined
    return <Modal {...common} title={first ? '注册并绑定成功' : '开放平台账号详情'} footer={<Space>
      <Button onClick={close}>{first ? '完成' : '关闭'}</Button>
      {accounts.some(a => a.actions.includes('bind')) && <Button type="primary" onClick={() => show({ kind: 'bind', openID: group.open_appid })}>
        {first ? '继续绑定账号' : '绑定账号'}</Button>}
    </Space>}>
      <div className="open-stack">
        <Space><strong>{group.name || '未命名'}</strong>
          {owner && <Button size="small" type="link" onClick={() => show({ kind: 'rename', openID: group.open_appid })}>修改名称</Button>}</Space>
        <Descriptions size="small" column={1} items={[
          { key: 'id', label: '开放平台 AppID', children: <Typography.Text copyable>{group.open_appid}</Typography.Text> },
          { key: 'source', label: '接入方式', children: sourceLabels[group.source] },
          { key: 'time', label: '最近核实', children: checkedTime(group.checked_at) },
        ]} />
        {first && <Alert type="success" showIcon title={`首个绑定账号为「${first.name || first.appid}」。仅获取 UnionID 无需设置登录邮箱。`} />}
        <div className="open-member">
          <div><strong>完善邮箱信息</strong><div className="subtle">{group.source === 'created'
            ? '如需独立登录开放平台，可由微信账号管理员设置。' : '适用于服务商代注册且尚未设置登录邮箱的账号。'}</div></div>
          {emailAccounts(group, accounts).length ? <Button type="link" onClick={() => setGuide(true)}>查看指引</Button>
            : <span className="subtle">请先绑定或核实微信账号。</span>}
        </div>
        <strong>已绑定的微信账号 · {rows.length}</strong>
        {rows.map(a => <div className="open-member" key={a.appid}>
          <span>{a.name || '未命名'} · {accountType(a)}</span><Typography.Text copyable>{a.appid}</Typography.Text>
          {a.actions.includes('unbind') && <Button danger type="link" onClick={() => show({ kind: 'unbind', openID: group.open_appid, appid: a.appid })}>解绑</Button>}
        </div>)}
        {!rows.length && <span className="subtle">暂无可见绑定。能否重新绑定以微信核实结果为准。</span>}
      </div>
    </Modal>
  }
  if (kind === 'rename') {
    if (!owner || !group) return null
    return <Modal {...common} title="修改开放平台账号名称" okText="保存" okButtonProps={{ disabled: !name.trim() }}
      onOk={() => rename(group, name.trim())}>{nameField}</Modal>
  }
  if (kind === 'delete') {
    if (!owner || group?.id !== dialog.id) return null
    return <Modal {...common} title="确认删除开放平台账号？" okText="确认删除" okButtonProps={{ danger: true }}
      onOk={() => remove(group)}>
      <div className="open-stack">
        <div>账号名称 {group.name || '未命名'}</div>
        <div>开放平台 AppID <Typography.Text copyable>{group.open_appid}</Typography.Text></div>
        <Alert type="warning" showIcon title="仅删除当前工作空间的记录和本地名称，不会注销微信侧账号。"
          description="如果以后同步时发现该账号仍有绑定，它会重新出现在列表中。" />
      </div>
    </Modal>
  }
  if (kind === 'unbind') {
    if (!account?.actions.includes('unbind') || account.open_appid !== dialog.openID) return null
    return <Modal {...common} title="解绑开放平台账号" okText="确认解绑" okButtonProps={{ danger: true, disabled: text !== appid }}
      onOk={() => change(account.appid, { action: 'unbind', open_appid: dialog.openID, confirm_appid: text })}>
      <div className="open-stack">
        <Alert type="warning" showIcon title="解绑可能影响用户登录和会员识别"
          description="解绑后历史身份记录将停用，重新绑定需重新积累。换绑后同一用户的 UnionID 可能变化，下游需自行处理账号关联。" />
        <div>微信账号 {account.name} · 微信 AppID <Typography.Text copyable>{account.appid}</Typography.Text></div>
        <div>{group?.name} · 开放平台 AppID <Typography.Text copyable>{account.open_appid}</Typography.Text></div>
        <label>输入完整微信 AppID 确认解绑（区分大小写）
          <Input autoComplete="off" value={text} onChange={e => setText(e.target.value)} /></label>
      </div>
    </Modal>
  }

  const create = kind === 'create'
  const available = accounts.filter(a => a.actions.includes(kind))
  const selected = available.find(a => a.appid === appid)
  const same = selected?.principal_name && groups.find(g =>
    members(g, accounts).some(a => a.principal_name === selected.principal_name))
  const chosen = groups.find(g => g.open_appid === target)
  const openID = manual ? text.trim() : chosen?.open_appid
  const valid = selected && (create || (openID && /^[a-zA-Z0-9_-]{1,64}$/.test(openID)))
  function submit() {
    if (!valid || !selected) return
    if (create) change(selected.appid, { action: 'create', name: name.trim() || undefined })
    else if (!review) setReview(true)
    else if (openID) change(selected.appid, { action: 'bind', open_appid: openID })
  }
  return <Modal {...common} title={create ? '注册并绑定开放平台账号' : '绑定已有开放平台账号'}
    okText={create ? '注册并绑定' : review ? '确认绑定' : '下一步'} okButtonProps={{ disabled: !valid }}
    onOk={submit} cancelText={review ? '返回' : '取消'} onCancel={review && !busy ? () => setReview(false) : close}>
    <div className="open-stack">
      <label>{create ? '首个微信账号' : '待绑定的微信账号'}
        <Select disabled={review} value={selected?.appid} placeholder="选择尚未绑定的微信账号" onChange={setAppid}
          options={available.map(a => ({ value: a.appid, label: `${a.name || '未命名'} · ${accountType(a)} · ${a.appid}` }))} /></label>
      {selected && <div className="open-summary">微信 AppID <Typography.Text copyable>{selected.appid}</Typography.Text>
        <div>账号主体 {selected.principal_name || '—'}</div></div>}
      {create ? <>
        {nameField}
        {same && <Alert type="warning" showIcon title={`已有相同主体名称的微信账号绑定到「${same.name || same.open_appid}」。`}
          action={<Button onClick={() => show({ kind: 'bind', appid, openID: same.open_appid })}>绑定已有</Button>} />}
        <p>代注册无需邮箱，系统会自动绑定首个微信账号并继承其主体。如需独立登录，注册后可完善邮箱信息。试用小程序不能注册，未认证时仅限同主体，最多绑定 5 个账号，实际资格和额度由微信判定。</p>
      </> : review ? <Alert type="info" showIcon title="请核对目标开放平台账号" description={<>
        {!manual && chosen?.name} 开放平台 AppID <Typography.Text copyable>{openID}</Typography.Text>
      </>} /> : <>
        <Segmented value={manual ? '手动填写' : '选择已有'} options={['选择已有', '手动填写']} onChange={v => setManual(v === '手动填写')} />
        {manual ? <label>开放平台 AppID<Input value={text} maxLength={64} onChange={e => setText(e.target.value)} />
          <span className="subtle">{text && !valid && selected ? '请核对 AppID，仅支持字母、数字、下划线和连字符。' : '仅用于本次绑定，微信核实后才会显示在列表。'}</span></label> :
          <Select value={chosen?.open_appid} placeholder="选择开放平台账号" onChange={setTarget}
            options={groups.map(g => ({ value: g.open_appid, label: `${g.name || '未命名'} · ${g.open_appid}` }))} />}
        <p>官网注册且未认证的账号不支持此方式。主体、认证和绑定额度由微信判定。</p>
      </>}
    </div>
  </Modal>
}
