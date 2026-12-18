import { PlusOutlined, ReloadOutlined } from '@ant-design/icons'
import { Alert, Button, Checkbox, Modal, Space, Tag } from 'antd'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api, errorText, type ApiPath } from '../../lib/api'
import { dateText, notifyContent, platformDraftEditorPath, platformDraftPath, wechatDraftStatus, type Article, type Draft, type PlatformDraft } from '../../lib/officialContent'
import { useRequest } from '../../lib/useRequest'
import { Loading, RequestError } from '../../ui'
import { ArticleCard } from './ArticleDetail'
import { ContentList, contentDetail, useContentList } from './ContentList'
import { platformDraftState, selectedDraftArticles } from './draftEditing'

export function PlatformDrafts({ path, canManage }: { path: ApiPath; canManage: boolean }) {
  const [page, setPage] = useState(1)
  const [copyID, setCopyID] = useState<string>()
  const [result, reload] = useContentList<PlatformDraft>(`${path}/platform-drafts`, path, 'drafts', page)
  return <>
    <div className="oa-toolbar"><h2>平台草稿</h2><Space>
      <Button icon={<ReloadOutlined aria-hidden />} onClick={reload}>刷新</Button>
      {canManage && <Button type="primary" icon={<PlusOutlined aria-hidden />} href={platformDraftEditorPath(path)} target="_blank" rel="noopener">新建图文</Button>}
    </Space></div>
    <ContentList result={result} reload={reload} empty="暂无平台草稿" page={page} setPage={setPage}>{items =>
      <table className="oa-drafts-table">
        <thead><tr><th>序号</th><th>图文</th><th>当前版本</th><th>最近推送</th><th>微信端</th><th>操作</th></tr></thead>
        <tbody>{items.map((item, index) => {
          const { pushed, locked } = platformDraftState(item)
          return <tr key={item.id}>
            <td>{(page - 1) * 20 + index + 1}</td>
            <td><strong>{item.articles[0]?.title || '未命名草稿'}</strong><div className="subtle">{item.articles.length} 篇</div></td>
            <td><Tag color={pushed ? 'success' : undefined}>{pushed ? '已推送' : '未推送'}</Tag></td>
            <td>{dateText(item.last_pushed_at)}</td>
            <td><WechatDraftStatus state={item.wechat_state} /></td>
            <td><Space size={6} wrap>
              <Button size="small" href={platformDraftEditorPath(path, item.id)} target="_blank" rel="noopener">{canManage && !locked ? '编辑' : '查看'}</Button>
              {canManage && <Button size="small" onClick={() => setCopyID(item.id)}>复制为新草稿</Button>}
            </Space></td>
          </tr>
        })}</tbody>
      </table>}
    </ContentList>
    {copyID && <CopyDraftDialog path={path} id={copyID} onClose={() => setCopyID(undefined)} />}
  </>
}

export function WechatDraftStatus({ state }: { state?: string }) {
  const status = state ? wechatDraftStatus[state] : undefined
  return status ? <Tag color={status.color}>{status.label}</Tag> : <span className="subtle">—</span>
}

export function CopyDraftDialog({ path, id, legacy = false, onClose }: {
  path: ApiPath; id: string; legacy?: boolean; onClose: () => void
}) {
  const [result, retry] = useRequest<Draft | PlatformDraft>(legacy ? contentDetail(path, 'drafts', id) : platformDraftPath(path, id))
  if (result.status !== 'success') return <Modal open centered title="复制为新草稿" footer={null} onCancel={onClose}>
    {result.status === 'loading' ? <Loading /> : <RequestError error={result.error} retry={retry} />}
  </Modal>
  return <CopyDraftForm path={path} id={id} draft={result.data} legacy={legacy} onClose={onClose} />
}

function CopyDraftForm({ path, id, draft, legacy, onClose }: {
  path: ApiPath; id: string; draft: Draft | PlatformDraft; legacy: boolean; onClose: () => void
}) {
  const navigate = useNavigate()
  const articleKey = (article: Article, index: number) => legacy ? String(index) : article.id ?? ''
  const [selected, setSelected] = useState(() => selectedDraftArticles(draft.articles, undefined, articleKey))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  async function save() {
    setSaving(true)
    setError('')
    try {
      const keys = selectedDraftArticles(draft.articles, selected, articleKey)
      const saved = await api<PlatformDraft>(legacy ? `${path}/platform-drafts/import-wechat` : `${platformDraftPath(path, id)}/copy`, {
        method: 'POST', body: legacy ? { media_id: id, revision: draft.revision, indices: keys.map(Number) } : { article_ids: keys },
      })
      notifyContent(path, 'drafts')
      onClose()
      await navigate(platformDraftEditorPath(path, saved.id))
    } catch (cause) { setError(errorText(cause)) } finally { setSaving(false) }
  }
  return <Modal open centered title="复制为新草稿" okText="复制草稿" cancelText="取消" confirmLoading={saving}
    okButtonProps={{ disabled: !selected.length }} onOk={() => void save()} onCancel={() => { if (!saving) onClose() }}>
    <p>选择要复制的文章，新草稿保留原来的篇目顺序。</p>
    <Checkbox.Group className="oa-copy-articles" value={selected} onChange={setSelected} disabled={saving}>
      {draft.articles.map((article, index) => <Checkbox key={articleKey(article, index)} value={articleKey(article, index)}>
        <ArticleCard article={article} path={path} index={index} />
      </Checkbox>)}
    </Checkbox.Group>
    <div className="oa-error-slot" aria-live="polite">{error && <Alert type="error" showIcon title={error} />}</div>
  </Modal>
}
