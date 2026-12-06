import { Alert, Modal } from 'antd'
import { useState, type ReactNode } from 'react'
import { errorText, type ApiPath } from '../../lib/api'
import { dateText, type ContentItem } from '../../lib/officialContent'
import { ArticleCard } from './ArticleDetail'

export function ConfirmAction({ title, okText, danger = false, children, run, onClose }: {
  title: string; okText: string; danger?: boolean; children: ReactNode; run: () => Promise<void>; onClose: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function confirm() {
    setBusy(true)
    setError('')
    try { await run(); onClose() }
    catch (cause) { setError(errorText(cause)) } finally { setBusy(false) }
  }
  return <Modal title={title} open centered okText={okText} cancelText="取消" confirmLoading={busy} okButtonProps={{ danger }}
    onOk={() => void confirm()} onCancel={() => { if (!busy) onClose() }}>
    {children}
    <div className="oa-error-slot" aria-live="polite">{error && <Alert type="error" title={error} showIcon />}</div>
  </Modal>
}

export function ArticleGroups<T extends ContentItem>({ path, items, actions, metadata, keyOf }: {
  path: ApiPath; items: T[]; actions: (item: T) => ReactNode; metadata?: (item: T) => ReactNode; keyOf?: (item: T) => string
}) {
  return <div className="oa-groups" role="list">{items.map(item => <section role="listitem" className="oa-group"
    key={keyOf?.(item) ?? item.media_id ?? item.article_id}>
    <div className="oa-group-articles">{item.articles?.length ? item.articles.map((article, index) =>
      <ArticleCard article={article} path={path} key={index} index={item.articles!.length > 1 ? index : undefined} />) : <strong>微信未返回文章</strong>}</div>
    <div className="oa-group-meta"><span>{item.articles?.length ?? 0} 篇</span>
      {metadata ? metadata(item) : <span className="subtle">{dateText(item.update_time)}</span>}</div>
    <div className="oa-group-actions">{actions(item)}</div>
  </section>)}</div>
}
