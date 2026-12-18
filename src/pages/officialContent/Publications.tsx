import { ReloadOutlined } from '@ant-design/icons'
import { Alert, Button, Input, Modal, Segmented, Space } from 'antd'
import { useEffect, useState } from 'react'
import { api, errorText, type ApiPath } from '../../lib/api'
import type { WeChatAccount } from '../../lib/model'
import { dateText, notifyContent, platformDraftEditorPath, type Capability, type ContentItem, type PublishJob } from '../../lib/officialContent'
import { useRequest } from '../../lib/useRequest'
import { Loading, RequestError } from '../../ui'
import { ArticleDetail, PublishStatus } from './ArticleDetail'
import { ArticleGroups, ConfirmAction } from './ContentActions'
import { ContentList, contentDetail, useContentList } from './ContentList'

type PublicationTab = 'jobs' | 'published'

export function Publications({ path, canPublish, account, publishedCapability, openJob, onCloseJob }: {
  path: ApiPath; canPublish: boolean; account: WeChatAccount; publishedCapability: Capability; openJob?: string; onCloseJob: () => void
}) {
  const [tab, setTab] = useState<PublicationTab>('jobs')
  const [page, setPage] = useState(1)
  const [selection, setSelection] = useState<ContentItem>()
  const [jobID, setJobID] = useState<string>()
  const [jobs, reloadJobs] = useContentList<PublishJob>(`${path}/publish-jobs`, path, 'records', tab === 'jobs' ? page : 1)
  const [published, reloadPublished] = useContentList<ContentItem>(tab === 'published' && publishedCapability.available ? `${path}/published` : null, path, 'records', page)
  const active = jobs.status === 'success' && jobs.data.items.some(job => job.status === 'submitting' || job.status === 'processing')
  useEffect(() => {
    if (!active) return
    const timer = window.setInterval(reloadJobs, 15000)
    return () => window.clearInterval(timer)
  }, [active, reloadJobs])
  return <>
    <div className="oa-toolbar"><h2>发布记录</h2><Button icon={<ReloadOutlined aria-hidden />} onClick={tab === 'jobs' ? reloadJobs : reloadPublished}>刷新</Button></div>
    <Segmented options={[{ value: 'jobs', label: '工作台发布任务' }, { value: 'published', label: '微信已发布' }]}
      value={tab} onChange={value => { setTab(value as PublicationTab); setPage(1) }} />
    {tab === 'jobs' ? <ContentList result={jobs} reload={reloadJobs} empty="暂无工作台发布任务" page={page} setPage={setPage}>{items =>
      <ArticleGroups path={path} items={items} keyOf={job => job.id} metadata={job => <><PublishStatus job={job} />
        <span className="subtle">{dateText(job.submitted_at)}</span></>} actions={job =>
        <Button size="small" onClick={() => setJobID(job.id)}>查看详情</Button>} />}
    </ContentList> : publishedCapability.available ?
      <ContentList result={published} reload={reloadPublished} empty="微信暂无已发布图文" page={page} setPage={setPage}>{items =>
        <ArticleGroups path={path} items={items} actions={item => <Button size="small" onClick={() => setSelection(item)}>查看详情</Button>} />}
      </ContentList> : <Alert className="oa-list-alert" type="warning" showIcon title="此公众号暂时无法读取微信的已发布记录"
        description={publishedCapability.reason === 'reauthorize' ? '请重新授权公众号。' : '请检查公众号的发布权限集。'} />}
    {selection && <PublishedDialog path={path} item={selection} onClose={() => setSelection(undefined)} account={account} />}
    {(openJob || jobID) && <JobDialog key={openJob || jobID} path={path} id={(openJob || jobID)!} account={account}
      canPublish={canPublish} reload={reloadJobs} onClose={() => { setJobID(undefined); if (openJob) onCloseJob() }} />}
  </>
}

function PublishedDialog({ path, item, onClose, account }: { path: ApiPath; item: ContentItem; onClose: () => void; account: WeChatAccount }) {
  const [result, retry] = useRequest<ContentItem>(contentDetail(path, 'published', item.article_id ?? ''))
  if (result.status === 'success') return <ArticleDetail path={path} kind="微信已发布" item={{ ...item, ...result.data }} onClose={onClose} account={account} />
  return <Modal open centered title="微信已发布详情" footer={null} onCancel={onClose}>
    {result.status === 'loading' ? <Loading /> : <RequestError error={result.error} retry={retry} />}
  </Modal>
}

function JobDialog({ path, id, account, canPublish, reload, onClose }: {
  path: ApiPath; id: string; account: WeChatAccount; canPublish: boolean; reload: () => void; onClose: () => void
}) {
  const jobPath: ApiPath = `${path}/publish-jobs/${encodeURIComponent(id)}`
  const [result, retry] = useRequest<PublishJob>(jobPath, { keepData: true })
  const [refreshing, setRefreshing] = useState(false)
  const [failure, setFailure] = useState('')
  const [resolve, setResolve] = useState(false)
  const [publishedID, setPublishedID] = useState('')
  const active = result.status === 'success' && (result.data.status === 'submitting' || result.data.status === 'processing')
  useEffect(() => {
    if (!active) return
    const timer = window.setInterval(retry, 8000)
    return () => window.clearInterval(timer)
  }, [active, retry])
  async function refresh() {
    setRefreshing(true)
    setFailure('')
    try {
      await api(`${jobPath}/refresh`, { method: 'POST' })
      retry()
      reload()
      notifyContent(path, 'records')
      notifyContent(path, 'drafts')
    }
    catch (error) { setFailure(errorText(error)) } finally { setRefreshing(false) }
  }
  if (result.status !== 'success') return <Modal open centered title="发布详情" footer={null} onCancel={onClose}>
    {result.status === 'loading' ? <Loading /> : <RequestError error={result.error} retry={retry} />}
  </Modal>
  const job = result.data
  return <>
    <ArticleDetail path={path} kind="发布详情" item={job} job={job} onClose={onClose} account={account} actions={<>
      {failure && <Alert className="oa-job-error" type="error" showIcon title={failure} />}
      <Space>
        {job.platform_draft_id && <Button href={platformDraftEditorPath(path, job.platform_draft_id)} target="_blank" rel="noopener">打开平台稿</Button>}
        {job.publish_id && <Button loading={refreshing} icon={<ReloadOutlined aria-hidden />} onClick={() => void refresh()}>查询微信状态</Button>}
        {job.status === 'unknown' && !job.resolved_at && canPublish &&
          <Button onClick={() => { setPublishedID(''); setResolve(true) }}>核对发布结果</Button>}
      </Space>
    </>} />
    {resolve && <ConfirmAction title="核对发布结果" okText={publishedID.trim() ? '确认已发布' : '确认未发布并解除限制'}
      danger={!publishedID.trim()} onClose={() => setResolve(false)} run={async () => {
        const articleID = publishedID.trim()
        await api(`${jobPath}/resolve`, { method: 'POST', body: articleID ? { article_id: articleID } : {} })
        retry()
        reload()
        notifyContent(path, 'records')
        notifyContent(path, 'drafts')
      }}>
      <p>请在「微信已发布」核对该公众号。已发布时填写图文 ID，确认未发布时可解除限制。</p>
      <label className="oa-setting">已发布图文 ID<Input value={publishedID} onChange={event => setPublishedID(event.target.value)} /></label>
    </ConfirmAction>}
  </>
}
