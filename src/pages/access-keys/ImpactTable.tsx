import { Table, Typography } from 'antd'
import type { KeyAction, KeyImpactItem } from '../../lib/keyPolicies'

export function ImpactTable({ items, actions, names }: {
  items: KeyImpactItem[]; actions: KeyAction[]; names?: ReadonlyMap<string, string>
}) {
  const labels = new Map(actions.map(action => [action.code, action.name]))
  const label = (code: string) => labels.get(code) ?? code
  const rows = items.flatMap(item => item.accounts.map(account => ({ key: item.id + ':' + account.appid, name: item.name, ...account })))
  return <Table size="small" pagination={false} dataSource={rows} columns={[
    { title: '序号', width: 56, render: (_, __, index) => index + 1 },
    { title: '密钥', dataIndex: 'name' },
    { title: '微信账号', render: (_, row) => <>{names?.get(row.appid)}<div>{row.appid}</div></> },
    { title: '权限变化', render: (_, row) => {
      const added = row.added.filter(code => !row.restored.includes(code))
      return <>
        {!!row.restored.length && <div>恢复 {row.restored.map(label).join('、')}</div>}
        {!!added.length && <div>新增 {added.map(label).join('、')}</div>}
        {!!row.removed.length && <div>移除 {row.removed.map(label).join('、')}</div>}
        {!row.added.length && !row.removed.length && '生效权限不变'}
      </>
    } },
    { title: '生效结果', render: (_, row) => <>
      <div>{row.allowed.length ? '允许 ' + row.allowed.map(label).join('、') : '无可用权限'}</div>
      {Object.entries(row.denied_by).map(([code, from]) => <div key={code}><Typography.Text type="danger">
        拒绝 {label(code)}（来自 {from.join('、')}）</Typography.Text></div>)}
      {!!row.unavailable.length && <Typography.Text type="secondary">不可用 {row.unavailable.map(label).join('、')}</Typography.Text>}
    </> },
  ]} />
}
