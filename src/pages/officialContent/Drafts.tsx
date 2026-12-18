import { ExportOutlined } from '@ant-design/icons'
import { Button, Modal, Space } from 'antd'
import { useState } from 'react'
import { api, type ApiPath } from '../../lib/api'
import type { WeChatAccount } from '../../lib/model'
import { contentQuery, draftEditorPath, notifyContent, platformDraftEditorPath, type Draft, type PublishJob } from '../../lib/officialContent'
import { useRequest } from '../../lib/useRequest'
import { Loading, RequestError } from '../../ui'
import { ArticleDetail } from './ArticleDetail'
import { ArticleGroups, ConfirmAction } from './ContentActions'
import { ContentList, contentDetail, useContentList } from './ContentList'
import { CopyDraftDialog } from './PlatformDrafts'

type DraftAction = 'view' | 'delete' | 'publish' | 'resolve' | 'copy'

export function Drafts({ path, canManage, canPublish, account, showRecords }: {
  path: ApiPath; canManage: boolean; canPublish: boolean; account: WeChatAccount; showRecords: (id: string) => void
}) {
  const [page, setPage] = useState(1)
  const [selection, setSelection] = useState<{ draft: Draft; action: DraftAction }>()
  const [result, reload] = useContentList<Draft>(`${path}/drafts`, path, 'wechat-drafts', page)
  return <>
    <div className="oa-toolbar"><h2>微信草稿</h2><Button onClick={reload}>刷新</Button></div>
    <ContentList result={result} reload={reload} empty="暂无草稿" page={page} setPage={setPage}>{items =>
      <ArticleGroups path={path} items={items} actions={draft => <Space size={4} wrap>
        <Button size="small" onClick={() => setSelection({ draft, action: 'view' })}>查看</Button>
        {draft.platform_draft_id ? <Button size="small" href={platformDraftEditorPath(path, draft.platform_draft_id)} target="_blank" rel="noopener">打开平台稿</Button> : <>
          {canManage && <Button size="small" href={draftEditorPath(path, draft.media_id)} target="_blank" rel="noopener" icon={<ExportOutlined aria-hidden />}>编辑</Button>}
          {canManage && <Button size="small" onClick={() => setSelection({ draft, action: 'copy' })}>复制为平台稿</Button>}
          {canPublish && <Button size="small" type="primary" onClick={() => setSelection({ draft, action: 'publish' })}>发布</Button>}
          {canManage && <Button size="small" type="text" danger onClick={() => setSelection({ draft, action: 'delete' })}>删除</Button>}
        </>}
      </Space>} />}
    </ContentList>
    {selection?.action === 'copy' && <CopyDraftDialog path={path} id={selection.draft.media_id} legacy onClose={() => setSelection(undefined)} />}
    {selection && selection.action !== 'copy' && <DraftDialog path={path} {...selection} account={account} onClose={() => setSelection(undefined)} onDeleted={reload}
      showRecords={showRecords} onResolve={canPublish ? () => setSelection({ ...selection, action: 'resolve' }) : undefined} />}
  </>
}

function DraftDialog({ path, draft, action, account, onClose, onDeleted, showRecords, onResolve }: {
  path: ApiPath; draft: Draft; action: DraftAction; account: WeChatAccount; onClose: () => void; onDeleted: () => void
  showRecords: (id: string) => void; onResolve?: () => void
}) {
  const [result, retry] = useRequest<Draft>(action === 'resolve' ? null : contentDetail(path, 'drafts', draft.media_id))
  if (action === 'resolve') return <ConfirmAction title="解除发布待核对" okText="确认解除" danger onClose={onClose}
    run={async () => { await api(`${path}/publish-block/resolve`, { method: 'POST', body: { media_id: draft.media_id } }) }}>
    <p>上一次发布可能已成功。请先在微信公众平台核对，再解除草稿的发布限制。</p>
  </ConfirmAction>
  if (result.status !== 'success') return <Modal open centered title="读取草稿" footer={null} onCancel={onClose}>
    {result.status === 'loading' ? <Loading /> : <RequestError error={result.error} retry={retry} />}
  </Modal>
  const current = { ...draft, ...result.data }
  if (action === 'view') return <ArticleDetail path={path} kind="草稿" item={current} account={account} onClose={onClose} />
  if (action === 'delete') return <ConfirmAction title="删除整组草稿" okText="删除草稿" danger onClose={onClose}
    run={async () => {
      await api(contentQuery(`${path}/drafts`, { media_id: draft.media_id, revision: current.revision ?? '' }), { method: 'DELETE' })
      onDeleted(); notifyContent(path, 'wechat-drafts')
    }}><p>此操作会从微信草稿箱删除本组 {current.articles.length} 篇文章。</p></ConfirmAction>
  return <ConfirmAction title="发布图文" okText="提交微信发布" onClose={onClose} run={async () => {
    const job = await api<PublishJob>(`${path}/publish-jobs`, { method: 'POST', body: { media_id: draft.media_id, revision: current.revision } })
    notifyContent(path, 'records'); notifyContent(path, 'wechat-drafts'); showRecords(job.id)
  }}>
    <p>将本组 {current.articles.length} 篇图文提交微信，处理成功后可以查看公开文章链接。此操作不会群发给粉丝。</p>
    <ul className="oa-publish-titles">{current.articles.map((article, index) => <li key={index}>{article.title || '未命名文章'}</li>)}</ul>
    {onResolve && <Button type="link" size="small" onClick={onResolve}>核对后解除旧任务限制</Button>}
  </ConfirmAction>
}
