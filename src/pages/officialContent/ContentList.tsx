import { Empty, Pagination } from 'antd'
import { useEffect, type ReactNode } from 'react'
import type { ApiPath } from '../../lib/api'
import { contentQuery, watchContent, type Page, type View } from '../../lib/officialContent'
import { useRequest } from '../../lib/useRequest'
import { Loading, RequestError } from '../../ui'

export function useContentList<T>(path: ApiPath | null, accountPath: ApiPath, view: View, page: number, limit = 20) {
  const query: ApiPath | null = path && `${path}${path.includes('?') ? '&' : '?'}${new URLSearchParams({ offset: String((page - 1) * limit), limit: String(limit) })}`
  const [result, reload] = useRequest<Page<T>>(query, { keepData: true })
  useEffect(() => watchContent(accountPath, changed => { if (changed === view) reload() }), [accountPath, reload, view])
  return [result, reload] as const
}

export function contentDetail(path: ApiPath, route: string, id: string, extra?: Record<string, string>) {
  return contentQuery(`${path}/${route}/detail`, { [route === 'published' ? 'article_id' : 'media_id']: id, ...extra })
}

export function ContentList<T>({ result, reload, children, empty, page, setPage, limit = 20 }: {
  result: ReturnType<typeof useContentList<T>>[0]; reload: () => void; children: (items: T[]) => ReactNode
  empty: string; page: number; setPage: (page: number) => void; limit?: number
}) {
  useEffect(() => {
    if (result.status === 'success' && page > 1 && (page - 1) * limit >= result.data.total) {
      setPage(Math.max(1, Math.ceil(result.data.total / limit)))
    }
  }, [limit, page, result, setPage])
  if (result.status === 'loading') return <Loading />
  if (result.status === 'error') return <RequestError error={result.error} retry={reload} />
  return <>{result.data.items.length ? children(result.data.items) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={empty} />}
    {result.data.total > limit && <Pagination className="oa-pagination" size="small" current={page} pageSize={limit}
      total={result.data.total} showSizeChanger={false} onChange={setPage} showTotal={total => `共 ${total} 项`} />}
  </>
}
