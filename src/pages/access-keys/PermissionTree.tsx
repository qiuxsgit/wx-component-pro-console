import { Fragment, useState, type Ref } from 'react'
import { CheckOutlined, CloseOutlined, DownOutlined, MinusOutlined, RightOutlined, SearchOutlined } from '@ant-design/icons'
import { Button, Checkbox, Input, Tag, type InputRef } from 'antd'
import type { KeyAction, KeyStatement, PolicyCatalog } from '../../lib/keyPolicies'

function accountType(action: KeyAction) {
  return action.account_types.length > 1 ? '全部类型' : action.account_types.includes(2) ? '小程序' : '服务号'
}

export function PermissionTree({ catalog, rule, readOnly, onChange, searchRef }: {
  catalog: PolicyCatalog; rule: KeyStatement; readOnly: boolean; onChange: (actions: string[]) => void; searchRef: Ref<InputRef>
}) {
  const [search, setSearch] = useState('')
  const [folded, setFolded] = useState<string[]>([])
  const selected = new Set(rule.Action)
  const deny = rule.Effect === 'Deny'
  const query = search.toLowerCase().trim()
  const groups = new Map<string, KeyAction[]>()
  const system = catalog.items.filter(policy => policy.kind === 'system')
  for (const action of catalog.actions) {
    const policy = system.find(p => p.document.Statement.some(s => s.Action.includes(action.code)))
    const name = (policy?.code === 'MessageTarget' ? system.find(p => p.code === 'MessageSend') : policy)?.name ?? policy?.name ?? '其他权限'
    if (!groups.has(name)) groups.set(name, [])
    groups.get(name)!.push(action)
  }
  const visible = [...groups].map(([name, items]) => ({ name, items: items.filter(action =>
    (!readOnly || selected.has(action.code)) && [name, action.name, action.code, accountType(action),
      action.account_types.includes(1) ? '公众号 服务号' : '', action.account_types.includes(2) ? '小程序' : '']
      .some(label => label.toLowerCase().includes(query))) })).filter(group => group.items.length)
  const expanded = visible.some(group => !folded.includes(group.name))
  function toggle(items: KeyAction[], checked: boolean) {
    const next = new Set(selected)
    for (const item of items) {
      if (checked) next.add(item.code)
      else next.delete(item.code)
    }
    onChange([...next])
  }
  return <div className={'key-split' + (deny ? ' deny' : '')}>
    <section className="key-pane">
      <header>可选权限<Input ref={searchRef} size="small" aria-label="搜索权限" placeholder="搜索权限、分类或账号类型" allowClear prefix={<SearchOutlined />}
        value={search} onChange={event => { setSearch(event.target.value); setFolded([]) }} />
        {!!visible.length && <Button size="small" type="link" onClick={() => setFolded(expanded ? visible.map(g => g.name) : [])}>
          {expanded ? '全部收起' : '全部展开'}</Button>}
      </header>
      <div className="key-pane-scroll" role="group" aria-label="权限树">
        {visible.length ? visible.map(({ name, items }) => {
          const count = items.filter(item => selected.has(item.code)).length
          const open = !folded.includes(name)
          return <Fragment key={name}>
            <div className="key-tree-row branch">
              <Button type="text" size="small" icon={open ? <DownOutlined /> : <RightOutlined />} aria-expanded={open}
                aria-label={(open ? '收起' : '展开') + name} onClick={() => setFolded(open ? [...folded, name] : folded.filter(n => n !== name))} />
              <Checkbox aria-label={name} checked={count === items.length} indeterminate={count > 0 && count < items.length}
                disabled={readOnly} onChange={event => toggle(items, event.target.checked)}>{name} <small>{count} / {items.length}</small></Checkbox>
            </div>
            {open && items.map(item => <div className="key-tree-row" key={item.code}>
              <Checkbox aria-label={item.name} title={item.code} checked={selected.has(item.code)} disabled={readOnly}
                onChange={event => toggle([item], event.target.checked)}>{item.name}</Checkbox>
              <small>{accountType(item)}</small>
            </div>)}
          </Fragment>
        }) : '没有匹配的权限'}
      </div>
    </section>
    <section className="key-pane">
      <header><span>{deny ? '拒绝的权限' : '允许的权限'} <Tag color={deny ? 'error' : 'processing'}>{selected.size}</Tag></span>
        {!readOnly && selected.size > 0 && <Button type="link" size="small" onClick={() => onChange([])}>清空</Button>}
      </header>
      <div className="key-pane-scroll">
        {selected.size ? [...groups].map(([name, items]) => {
          const chosen = items.filter(item => selected.has(item.code))
          return chosen.length ? <Fragment key={name}>
            <div className="key-selected-category">{name}</div>
            {chosen.map(item => <div key={item.code} className="key-selected">{deny ? <MinusOutlined /> : <CheckOutlined />}{item.name}
              {!readOnly && <Button type="text" size="small" aria-label={'移除' + item.name} icon={<CloseOutlined />} onClick={() => toggle([item], false)} />}
            </div>)}
          </Fragment> : null
        }) : '暂未选择权限'}
      </div>
    </section>
  </div>
}
