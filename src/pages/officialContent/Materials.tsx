import { CloudUploadOutlined, FileImageOutlined, PlayCircleOutlined } from '@ant-design/icons'
import { Alert, Button, Input, Modal, Segmented, Space, Table } from 'antd'
import { useEffect, useRef, useState } from 'react'
import { api, errorText, type ApiPath } from '../../lib/api'
import type { WeChatAccount } from '../../lib/model'
import { contentQuery, dateText, notifyContent, uploadContentFile, type ContentItem, type MaterialType } from '../../lib/officialContent'
import { useRequest } from '../../lib/useRequest'
import { Loading, RequestError } from '../../ui'
import { ArticleDetail, CopyID } from './ArticleDetail'
import { ContentList, contentDetail, useContentList } from './ContentList'
import { ArticleGroups, ConfirmAction } from './ContentActions'

const kinds = { image: '图片', video: '视频', voice: '语音', news: '历史图文' }
const accepts = { image: '.jpg,.jpeg,.png,.bmp,.gif', video: '.mp4', voice: '.mp3,.amr,.wav,.wma' }
type UploadKind = keyof typeof accepts

export function Materials({ path, canManage, account }: { path: ApiPath; canManage: boolean; account: WeChatAccount }) {
  const [kind, setKind] = useState<MaterialType>('image')
  const [page, setPage] = useState(1)
  const [upload, setUpload] = useState(false)
  const [selected, setSelected] = useState<ContentItem>()
  const [remove, setRemove] = useState<ContentItem>()
  const [result, reload] = useContentList<ContentItem>(contentQuery(`${path}/materials`, { type: kind }), path, 'materials', page)

  return <>
    <div className="oa-toolbar"><h2>素材库</h2>{canManage && kind !== 'news' && <Button type="primary" icon={<CloudUploadOutlined aria-hidden />} onClick={() => setUpload(true)}>上传{kinds[kind]}</Button>}</div>
    <Segmented options={Object.entries(kinds).map(([value, label]) => ({ value: value as MaterialType, label }))}
      value={kind} onChange={value => { setKind(value); setPage(1) }} />
    <ContentList result={result} reload={reload} empty={`暂无${kinds[kind]}素材`} page={page} setPage={setPage}>{items =>
      kind === 'news' ? <ArticleGroups path={path} items={items} actions={item => <Button size="small" onClick={() => setSelected(item)}>查看</Button>} /> :
        kind === 'voice' ? <Table className="oa-voice-table" rowKey="media_id" size="small" pagination={false} dataSource={items} columns={[
          { title: '序号', width: 60, render: (_, __, i) => (page - 1) * 20 + i + 1 },
          { title: '语音', dataIndex: 'name', render: (name?: string) => name || '未命名语音' },
          { title: '素材 ID', dataIndex: 'media_id', render: value => <CopyID value={value} /> },
          { title: '更新时间', dataIndex: 'update_time', render: value => dateText(value) },
          { title: '操作', align: 'right', render: (_value, item) => <Space>
            <Button size="small" onClick={() => setSelected(item)}>播放</Button>
            {canManage && <Button size="small" type="text" danger onClick={() => setRemove(item)}>删除</Button>}
          </Space> },
        ]} /> :
          <div className="oa-media-grid">{items.map(item => <div className="oa-media-card" key={item.media_id}>
            <button type="button" className="oa-media-preview" aria-label={`预览 ${item.name || kinds[kind]}`} onClick={() => setSelected(item)}>
              {kind === 'video' ? <VideoThumb url={item.view_url} /> : <ImageThumb url={item.view_url} />}
            </button>
            <div className="oa-media-caption"><strong title={item.name}>{item.name || `未命名${kinds[kind]}`}</strong>
              <span>{dateText(item.update_time)}</span>
              {canManage && <Button type="link" danger size="small" aria-label={`删除 ${item.name || kinds[kind]}`} onClick={() => setRemove(item)}>删除</Button>}
            </div>
          </div>)}</div>}
    </ContentList>
    {upload && kind !== 'news' && <MaterialUpload path={path} kind={kind} onClose={() => setUpload(false)} onDone={() => {
      setUpload(false); setPage(1); reload(); notifyContent(path, 'materials')
    }} />}
    {selected && <MaterialPreview path={path} kind={kind} item={selected} onClose={() => setSelected(undefined)} account={account} />}
    {remove && <ConfirmAction title={`删除${kinds[kind]}素材`} okText="删除素材" danger onClose={() => setRemove(undefined)}
      run={async () => {
        await api(contentQuery(`${path}/materials`, { type: kind, media_id: remove.media_id ?? '' }), { method: 'DELETE' })
        reload(); notifyContent(path, 'materials')
      }}>
      <p>删除「{remove.name || remove.media_id}」会从微信素材库移除此文件。引用此素材的内容可能受影响。</p>
    </ConfirmAction>}
  </>
}

function ImageThumb({ url }: { url?: string }) {
  const [failed, setFailed] = useState(false)
  return url && !failed ? <img src={url} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} /> : <FileImageOutlined aria-hidden />
}

let activeThumbnails = 0
const pendingThumbnails = new Set<() => void>()
function loadThumbnails() {
  for (const start of pendingThumbnails) {
    if (activeThumbnails >= 2) return
    pendingThumbnails.delete(start)
    start()
  }
}

function VideoThumb({ url }: { url?: string }) {
  const node = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    const video = node.current
    if (!video || !url) return
    let active = false
    const finish = () => {
      if (!active) return
      active = false
      activeThumbnails--
      loadThumbnails()
    }
    const show = () => { video.style.visibility = 'visible'; finish() }
    const start = () => {
      active = true
      activeThumbnails++
      video.src = `${url}#t=0.1`
    }
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return
      observer.disconnect()
      pendingThumbnails.add(start)
      loadThumbnails()
    })
    video.addEventListener('loadeddata', show)
    video.addEventListener('error', finish)
    observer.observe(video)
    return () => {
      observer.disconnect()
      pendingThumbnails.delete(start)
      video.removeEventListener('loadeddata', show)
      video.removeEventListener('error', finish)
      video.removeAttribute('src')
      video.style.visibility = 'hidden'
      video.load()
      finish()
    }
  }, [url])
  return <><video ref={node} muted preload="auto" playsInline aria-hidden /><span className="oa-play"><PlayCircleOutlined aria-hidden /></span></>
}

function MaterialPreview({ path, kind, item, onClose, account }: {
  path: ApiPath; kind: MaterialType; item: ContentItem; onClose: () => void; account: WeChatAccount
}) {
  const [result, retry] = useRequest<ContentItem>(kind === 'news' || kind === 'video' ? contentDetail(path, 'materials', item.media_id ?? '', { type: kind }) : null)
  if (kind === 'news' && result.status === 'success') {
    return <ArticleDetail kind="历史图文" path={path} item={{ ...item, ...result.data }} onClose={onClose} account={account} />
  }
  return <Modal open centered title={item.name || `${kinds[kind]}预览`} width={kind === 'voice' ? 480 : 760} onCancel={onClose}
    footer={<Button onClick={onClose}>关闭</Button>}>
    {kind === 'news' ? result.status === 'error' ? <RequestError error={result.error} retry={retry} /> : <Loading /> : <>
      <div className="oa-media-full">
        {kind === 'image' && <ImageThumb url={item.view_url} />}
        {kind === 'video' && <video src={item.view_url} controls playsInline preload="metadata" aria-label={item.name || '视频'} />}
        {kind === 'voice' && <audio src={item.view_url} controls aria-label={item.name || '语音'} />}
      </div>
      <dl className="oa-fields">
        <div><dt>素材 ID</dt><dd><CopyID value={item.media_id} /></dd></div>
        <div><dt>更新时间</dt><dd>{dateText(item.update_time)}</dd></div>
        {kind === 'video' && result.status === 'success' && <>
          {result.data.title && <div><dt>视频标题</dt><dd>{result.data.title}</dd></div>}
          {result.data.description && <div><dt>视频说明</dt><dd>{result.data.description}</dd></div>}
        </>}
        {kind === 'video' && result.status === 'error' && <RequestError error={result.error} retry={retry} />}
        {item.view_url && <div><dt>素材文件</dt><dd><a href={item.view_url} download={item.name || kinds[kind]}>下载文件</a></dd></div>}
      </dl>
    </>}
  </Modal>
}

function MaterialUpload({ path, kind, onClose, onDone }: { path: ApiPath; kind: UploadKind; onClose: () => void; onDone: () => void }) {
  const [file, setFile] = useState<File>()
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const chooser = useRef<HTMLInputElement>(null)
  const videoTitle = useRef<React.ComponentRef<typeof Input>>(null)
  const videoDescription = useRef<React.ComponentRef<typeof Input.TextArea>>(null)
  async function submit() {
    setError('')
    if (!file) { setError('请选择文件'); chooser.current?.focus(); return }
    if (kind === 'video' && (!title.trim() || !description.trim())) {
      setError('请填写视频标题和说明')
      if (!title.trim()) videoTitle.current?.focus()
      else videoDescription.current?.focus()
      return
    }
    setBusy(true)
    try { await uploadContentFile(path, file, kind, title, description); onDone() }
    catch (cause) { setError(errorText(cause)) } finally { setBusy(false) }
  }
  return <Modal open centered title={`上传${kinds[kind]}`} okText="上传" cancelText="取消" onOk={() => void submit()} confirmLoading={busy}
    onCancel={() => { if (!busy) onClose() }}>
    <div className="oa-form">
      <label>素材文件<input ref={chooser} type="file" accept={accepts[kind]} onChange={event => setFile(event.target.files?.[0])} /></label>
      <small className="subtle">{accepts[kind].replaceAll('.', '').replaceAll(',', ' / ').toUpperCase()}，最多 {kind === 'voice' ? 2 : 10} MB</small>
      {kind === 'video' && <>
        <label>视频标题<Input ref={videoTitle} value={title} onChange={event => setTitle(event.target.value)} /></label>
        <label>视频说明<Input.TextArea ref={videoDescription} value={description} onChange={event => setDescription(event.target.value)} /></label>
      </>}
      <div className="oa-error-slot" aria-live="polite">{error && <Alert type="error" title={error} showIcon />}</div>
    </div>
  </Modal>
}
