import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ReloadOutlined, SearchOutlined } from '@ant-design/icons'
import { Button, Empty, Flex, Input, Pagination, Select, Table, Tooltip, Typography } from 'antd'
import { api, type ApiPath } from '../lib/api'
import { RequestError } from '../ui'

type User = { openid: string; unionid: string; first_seen_at: string; last_seen_at: string; exchange_count: number }
type List = { total: number; items: User[] }

const date = new Intl.DateTimeFormat('sv-SE', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
const timestamp = (value: string) => date.format(new Date(value))
const identity = (value: string) => value
  ? <Typography.Text className="account-detail-mono" copyable={{ text: value }} ellipsis={{ tooltip: value }}>{value}</Typography.Text>
  : <Typography.Text type="secondary">—</Typography.Text>

export function MPUsers({ path }: { path: ApiPath }) {
  const scroll = useRef<HTMLDivElement>(null)
  const [fit, setFit] = useState(0)
  const [manual, setManual] = useState(0)
  const [draft, setDraft] = useState('')
  const [query, setQuery] = useState({ openid: '', offset: 0 })
  const [result, setResult] = useState<{ query: typeof query; size: number; data?: List; error?: unknown }>()
  const size = manual || fit
  const page = size ? Math.floor(query.offset / size) + 1 : 1
  const start = (page - 1) * size
  const current = result?.query === query && result.size === size ? result : undefined
  const data = current?.data
  const total = data?.total ?? 0

  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      // 表头和每一行均高 38px，分页栏在滚动区外。
      setFit(Math.max(1, Math.min(100, Math.floor(entry.contentRect.height / 38) - 1)))
    })
    observer.observe(scroll.current!)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!size) return
    const controller = new AbortController()
    const { signal } = controller
    scroll.current!.scrollTop = 0
    void api<List>(`${path}/users/list`, {
      method: 'POST', signal, body: { page, page_size: size, openid: query.openid || undefined },
    }).then(
      data => { if (!signal.aborted) setResult({ data, query, size }) },
      error => { if (!signal.aborted) setResult({ error, query, size }) },
    )
    return () => controller.abort()
  }, [path, query, page, size])

  const search = () => setQuery({ openid: draft.trim(), offset: 0 })
  const refresh = () => setQuery({ ...query })
  function clear() {
    setDraft('')
    setQuery({ openid: '', offset: 0 })
  }
  return <section className="mp-users">
    <Flex align="center" justify="space-between" gap={8}>
      <Flex align="center" gap={10}>
        <b>{query.openid ? '匹配' : '共'} {data ? total : '—'} 人</b>
        <span className="mp-users-hint">仅统计成功换码的用户，按 OpenID 去重</span>
      </Flex>
      <Flex gap={8}>
        <Input prefix={<SearchOutlined />} placeholder="输入完整 OpenID" allowClear value={draft} style={{ width: 254 }}
          onChange={e => e.target.value ? setDraft(e.target.value) : clear()} onPressEnter={search} />
        <Button type="primary" onClick={search}>查询</Button>
        <Tooltip title="刷新列表"><Button aria-label="刷新列表" icon={<ReloadOutlined spin={!current} />} onClick={refresh} /></Tooltip>
      </Flex>
    </Flex>
    <div className="mp-users-scroll" ref={scroll}>
      {current?.error ? <RequestError error={current.error} retry={refresh} /> :
        <Table<User> size="small" rowKey="openid" tableLayout="fixed" pagination={false} loading={!current} dataSource={data?.items ?? []}
          locale={{ emptyText: !current ? null : query.openid
            ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="没有找到匹配的用户"><Button onClick={clear}>查看全部用户</Button></Empty>
            : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无换码记录，用户首次通过服务商成功换码后将在这里显示。" /> }}
          columns={[
            { title: '序号', width: 60, render: (_, __, index) => start + index + 1 },
            { title: 'OpenID', dataIndex: 'openid', render: identity },
            { title: 'UnionID', dataIndex: 'unionid', render: identity },
            { title: '首次记录', dataIndex: 'first_seen_at', width: '18%', render: timestamp },
            { title: '最近换码', dataIndex: 'last_seen_at', width: '18%', render: timestamp },
            { title: '换码次数', dataIndex: 'exchange_count', align: 'right', width: 100 },
          ]} />}
    </div>
    <Flex align="center" justify="space-between" className="mp-users-footer">
      <Typography.Text type="secondary">{total ? `正在显示第 ${start + 1}–${start + data!.items.length} 条` : ' '}</Typography.Text>
      <Flex align="center" gap={12}>
        <Pagination current={page} total={total} pageSize={size || 1} onChange={p => setQuery({ ...query, offset: (p - 1) * size })} showSizeChanger={false} />
        <Select aria-label="每页条数" value={manual} style={{ width: 148 }} onChange={n => { setManual(n); setQuery({ ...query, offset: 0 }) }}
          options={[{ value: 0, label: `自动 · ${fit} 条/页` }, ...[10, 20, 50, 100].map(n => ({ value: n, label: `${n} 条/页` }))]} />
      </Flex>
    </Flex>
  </section>
}
