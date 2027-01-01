import { useEffect, useState } from 'react'
import { Button, Empty, Input, Pagination } from 'antd'
import { api, type ApiPath } from '../lib/api'
import { Loading, RequestError } from '../ui'

type UserPage = { total: number; items: { openid: string; last_seen_at: string }[] }
const date = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeStyle: 'short' })
const size = 4

export function MPRecipientPicker({ path, onPick }: {
  path: ApiPath; onPick: (openid: string) => void
}) {
  const [draft, setDraft] = useState('')
  const [query, setQuery] = useState({ page: 1, word: '' })
  const [result, setResult] = useState<{ query: typeof query; data?: UserPage; error?: unknown }>()
  const current = result?.query === query ? result : undefined
  const data = current?.data
  const search = () => setQuery({ page: 1, word: draft.trim() })

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const { page, word } = query
    void api<UserPage>(`${path}/users/list`, {
      method: 'POST', signal, body: { page, page_size: size, openid: word || undefined },
    }).then(
      data => { if (!signal.aborted) setResult({ query, data }) },
      error => { if (!signal.aborted) setResult({ query, error }) },
    )
    return () => controller.abort()
  }, [path, query])

  return <div>
    <h3>选择小程序用户</h3>
    <div className="subscribe-recipient">
      <Input autoFocus allowClear aria-label="搜索接收人" placeholder="输入完整 OpenID" value={draft}
        onChange={event => {
          setDraft(event.target.value)
          if (!event.target.value) setQuery({ page: 1, word: '' })
        }} onPressEnter={search} />
      <Button onClick={search}>查询</Button>
    </div>
    {!current ? <Loading /> : !data ? <RequestError error={current.error} retry={() => setQuery({ ...query })} /> : <>
      <div className="subscribe-people">
        {data.items.some(row => row.openid) ? data.items.map(row => {
          const id = row.openid
          return id && <button key={id} type="button" className="subscribe-person" aria-label={'选择 ' + id} onClick={() => onPick(id)}>
            {id}<span className="subtle">最近换码 · {date.format(new Date(row.last_seen_at))}</span>
          </button>
        }) : <Empty description="暂无匹配的用户" />}
      </div>
      <Pagination current={query.page} total={data.total} pageSize={size} size="small" showSizeChanger={false}
        hideOnSinglePage onChange={page => setQuery({ ...query, page })} />
    </>}
  </div>
}
