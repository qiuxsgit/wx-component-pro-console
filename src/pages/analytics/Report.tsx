import { Button, Modal, Pagination, Skeleton } from 'antd'
import { useEffect, useState, type ReactNode } from 'react'
import { analyticsPath, percent, type Item, type Params, type Report, type Scope, type Value } from '../../lib/analytics'
import { errorText } from '../../lib/api'
import { useRequest } from '../../lib/useRequest'

export function Change({ value }: { value: Value }) {
  if (value == null) return <>—</>
  return <span className={value > 0 ? 'an-up' : value < 0 ? 'an-down' : undefined}>{value > 0 && '+'}{percent(value)}</span>
}

export const states: Record<string, string> = {
  ok: '已同步', empty: '暂无统计数据', partial: '部分完成', delayed: '微信数据延迟', blocked: '暂不可用', error: '读取失败',
}

export function Result({ request: [result, retry], children, empty, compact }: {
  request: ReturnType<typeof useRequest<Report>>; children: (data: Report) => ReactNode; empty?: string; compact?: boolean
}) {
  if (result.status === 'loading') return <div className="an-loading" role="status" aria-label="正在读取数据">
    <Skeleton active title={false} paragraph={{ rows: compact ? 1 : 3 }} />
  </div>
  const data = result.status === 'success' ? result.data : undefined
  if (!data || data.state === 'error') return <div className="an-state an-down" role="alert">
    {result.status === 'error' ? errorText(result.error) : data?.message || '读取失败'}
    <Button size="small" type="link" onClick={retry}>重试</Button>
  </div>
  if (data.state === 'blocked' || data.state === 'empty') return <div className="an-state">{data.message || empty || states[data.state]}</div>
  return <>
    {compact && data.state === 'partial' && data.covered != null && data.total != null && data.total > data.covered
      ? <span className="an-coverage" title={data.message}>覆盖 {data.covered}/{data.total}</span>
      : (data.state === 'partial' || data.state === 'delayed') && <div className="an-warning">{data.message || states[data.state]}</div>}
    {children(data)}
  </>
}

interface QueryProps {
  scope: Scope
  endpoint: string
  params?: Params
  empty?: string
}

export function Query({ scope, endpoint, params, ...props }: QueryProps & { children: (data: Report) => ReactNode }) {
  const request = useRequest<Report>(analyticsPath(scope, endpoint, params), scope)
  return <Result request={request} {...props} />
}

export const pageSize = 20
export function Pager({ total = 0, page, onChange }: { total?: number; page: number; onChange: (page: number) => void }) {
  return <Pagination className="an-pager" size="small" hideOnSinglePage showSizeChanger={false} current={page} total={total} pageSize={pageSize} onChange={onChange} />
}

type Columns = { headers: string[]; cells: (item: Item) => ReactNode[] }
export function Rows({ headers, cells, items, page = 1, empty }: Columns & { items?: Item[]; page?: number; empty?: string }) {
  if (!items?.length) return <div className="an-state">{empty || '暂无统计数据'}</div>
  return <div className="an-scroll"><table className="an-table">
    <thead><tr><th>序号</th>{headers.map(title => <th key={title}>{title}</th>)}</tr></thead>
    <tbody>{items.map((item, index) => <tr key={index}>
      <td>{(page - 1) * pageSize + index + 1}</td>
      {cells(item).map((value, i) => <td key={i}>{value ?? '—'}</td>)}
    </tr>)}</tbody>
  </table></div>
}

function Page({ scope, endpoint, params, empty, ...columns }: QueryProps & Columns) {
  const [page, setPage] = useState(1)
  return <Query scope={scope} endpoint={endpoint} params={{ ...params, page, limit: pageSize }} empty={empty}>{data => <>
    <Rows {...columns} items={data.items} page={page} empty={empty} />
    <Pager total={data.total} page={page} onChange={setPage} />
  </>}</Query>
}

export function TablePanel({ title, extra, ...props }: QueryProps & Columns & { title: ReactNode; extra?: ReactNode }) {
  return <section className="an-panel an-list">
    <div className="an-between"><h2>{title}</h2>{extra}</div>
    <Page key={analyticsPath(props.scope, props.endpoint, props.params)} {...props} />
  </section>
}

export function Dialog({ title, close, children, action }: { title: ReactNode; close: () => void; children: ReactNode; action?: ReactNode }) {
  const [trigger] = useState(() => document.activeElement)
  useEffect(() => () => {
    if (trigger instanceof HTMLElement) trigger.focus({ preventScroll: true })
  }, [trigger])
  return <Modal width={720} open centered title={title} onCancel={close}
    footer={<><Button onClick={close}>关闭</Button>{action}</>}>
    <div className="analytics an-dialog">{children}</div>
  </Modal>
}
