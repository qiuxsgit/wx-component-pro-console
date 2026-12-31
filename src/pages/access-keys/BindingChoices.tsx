import { useState, type Ref } from 'react'
import { CloseOutlined } from '@ant-design/icons'
import { Button, Checkbox, Input, Select, Tag, type InputRef } from 'antd'
import { searchPolicies, type KeyBinding, type PolicyCatalog } from '../../lib/keyPolicies'
import { wechatType, type WeChatAccount } from '../../lib/model'

const kinds = { custom: '自定义', system: '系统', legacy: '迁移' }

export function BindingChoices({ catalog, scope, accounts, bindings, active, choose, onChange, policySearch, accountSearch }: {
  catalog: PolicyCatalog; scope: Map<string, Set<string>>; accounts: WeChatAccount[]; bindings: KeyBinding[]
  active?: KeyBinding; choose: (code: string) => void; onChange: (next: KeyBinding[]) => void
  policySearch: Ref<InputRef>; accountSearch: Ref<InputRef>
}) {
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState('')
  const [search, setSearch] = useState('')
  const [type, setType] = useState('')
  const q = search.toLowerCase().trim()
  const policies = new Map(catalog.items.map(p => [p.code, p]))
  const labels = new Map(catalog.actions.map(a => [a.code, a.name]))
  const choices = searchPolicies(catalog, query).filter(p => !kind || p.kind === kind)
  const allowed = active ? scope.get(active.policy_code) : undefined
  const available = accounts.filter(a => allowed ? allowed.has(a.appid) : a.auth_status === 1)
  const visible = available.filter(a => (!type || wechatType(a) === type) && (a.nick_name + ' ' + a.appid).toLowerCase().includes(q))
  const selected = active?.appids ?? []
  function select(code: string) {
    choose(code)
    setSearch('')
    setType('')
  }
  function toggle(code: string, checked: boolean) {
    if (checked) {
      onChange([...bindings, { policy_code: code, appids: [] }])
      select(code)
    } else {
      const next = bindings.filter(b => b.policy_code !== code)
      onChange(next)
      if (active?.policy_code === code) select(next[0]?.policy_code ?? '')
    }
  }
  function account(id: string, checked: boolean) {
    const appids = checked ? [...selected, id] : selected.filter(appid => appid !== id)
    onChange(bindings.map(b => b === active ? { ...b, appids } : b))
  }
  return <>
    <div className="key-split key-choices">
      <section className="key-pane">
        <header>权限策略<Input ref={policySearch} size="small" allowClear aria-label="搜索策略" placeholder="搜索策略代码、名称、备注或权限"
          value={query} onChange={e => setQuery(e.target.value)} />
          <Select size="small" aria-label="策略类型" value={kind} onChange={setKind}
            options={[{ value: '', label: '全部类型' }, ...Object.entries(kinds).map(([value, label]) => ({ value, label: label + '策略' }))]} />
        </header>
        <div className="key-choice-list">
          {choices.length ? <table><thead><tr><th>序号</th><th>策略名称 / 代码</th><th>类型</th><th>备注</th></tr></thead>
            <tbody>{choices.map((p, i) => <tr key={p.code} className={active?.policy_code === p.code ? 'current' : ''}>
              <td>{i + 1}</td><td><Checkbox aria-label={p.name + ' ' + p.code} disabled={!scope.has(p.code)} checked={bindings.some(b => b.policy_code === p.code)}
                title={p.document.Statement.map(s => (s.Effect === 'Allow' ? '允许 ' : '拒绝 ') + s.Action.map(c => labels.get(c) ?? c).join('、')).join('\n')}
                onChange={e => toggle(p.code, e.target.checked)}>{p.name}<small>{p.code}</small></Checkbox></td>
              <td><Tag>{kinds[p.kind]}</Tag></td><td>{p.remark || '—'}</td>
            </tr>)}</tbody></table> : <div className="key-empty">没有匹配的策略</div>}
        </div>
      </section>
      <section className="key-pane">
        <header>已选策略（{bindings.length}）</header>
        <div className="key-choice-list">
          {bindings.length ? bindings.map(({ policy_code: code, appids }) => {
            const policy = policies.get(code)
            const name = policy?.name ?? code
            return <div className={'key-choice' + (code === active?.policy_code ? ' current' : '')} key={code}>
              <Button type="text" aria-label={'选择策略 ' + code} aria-pressed={code === active?.policy_code} onClick={() => select(code)}>
                <span>{name}<small>{code}</small></span>
                {policy?.document.Statement.some(s => s.Effect === 'Deny') && <Tag color="error">含拒绝</Tag>}
                <small>{appids.length ? appids.length + ' 个账号' : '待选账号'}</small>
              </Button>
              <Button size="small" type="text" aria-label={'移除' + name} icon={<CloseOutlined />} onClick={() => toggle(code, false)} />
            </div>
          }) : <div className="key-empty">暂未选择策略</div>}
        </div>
      </section>
    </div>
    <div className="key-split key-choices">
      <section className="key-pane">
        <header>微信账号<Input ref={accountSearch} size="small" allowClear aria-label="搜索微信账号" placeholder="搜索账号名称或 AppID"
          value={search} onChange={e => setSearch(e.target.value)} />
          <Select size="small" aria-label="账号类型" value={type} onChange={setType}
            options={[{ value: '', label: '全部类型' }, ...Array.from(new Set(available.map(wechatType)), value => ({ value, label: value }))]} />
        </header>
        <div className="key-choice-list">
          {visible.length ? <table><thead><tr><th>序号</th><th>账号名称</th><th>类型</th><th>AppID</th></tr></thead>
            <tbody>{visible.map((a, i) => <tr key={a.appid}>
              <td>{i + 1}</td><td><Checkbox aria-label={a.nick_name + ' ' + a.appid} disabled={!active} checked={selected.includes(a.appid)}
                onChange={e => account(a.appid, e.target.checked)}>{a.nick_name || a.appid}</Checkbox>{a.auth_status !== 1 && <Tag>授权失效</Tag>}</td>
              <td>{wechatType(a)}</td><td>{a.appid}</td>
            </tr>)}</tbody></table> : <div className="key-empty">未找到账号</div>}
        </div>
      </section>
      <section className="key-pane">
        <header>已选账号（{selected.length}）<small>{active && policies.get(active.policy_code)?.name}</small></header>
        <div className="key-choice-list">
          {selected.length ? selected.map(id => {
            const a = accounts.find(item => item.appid === id)
            return <div key={id} className="key-choice">
              <span>{a?.nick_name}<small>{id}</small></span><small>{a && wechatType(a)}</small>
              <Button size="small" type="text" aria-label={'移除账号 ' + id} icon={<CloseOutlined />} onClick={() => account(id, false)} />
            </div>
          }) : <div className="key-empty">{active ? '暂未选择账号' : '请先选择策略'}</div>}
        </div>
      </section>
    </div>
  </>
}
