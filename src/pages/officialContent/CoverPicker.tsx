import { CloudUploadOutlined, ScissorOutlined } from '@ant-design/icons'
import { Alert, Button, Modal } from 'antd'
import { useRef, useState } from 'react'
import { api, directImage, type ApiPath } from '../../lib/api'
import { imageCost, pendingImageJob } from './imageJob'
import type { ImagePlan } from './imagePlan'
import { contentQuery, type ContentItem } from '../../lib/officialContent'
import { ContentList, useContentList } from './ContentList'
import { CoverCrop } from './CoverCrop'

export function CoverPicker({ path, cover, original, onCrop, onSelect, focused, disabled = false, canSelect = true,
  onGenerate, plan, onDismiss }: {
  path: ApiPath; cover?: string; original?: string | File; onCrop: (file: File, original: File) => void
  onSelect: (item: ContentItem) => void; focused: React.RefObject<HTMLDivElement | null>
  disabled?: boolean; canSelect?: boolean; onGenerate?: () => void; plan?: ImagePlan; onDismiss: () => void
}) {
  const [loading, setLoading] = useState(false)
  const missingAsset = plan?.job?.state === 'succeeded' && !plan.job.asset_id
  const generating = plan?.submitting || pendingImageJob(plan?.job?.state) || (plan?.job?.state === 'succeeded' && !missingAsset)
  const issue = plan?.error || (missingAsset || plan?.job?.state === 'failed' ? plan.job?.error || '封面生成失败' : '')
  const cost = plan?.job && imageCost(plan.job)
  const [file, setFile] = useState<File>()
  const [materials, setMaterials] = useState(false)
  const [drag, setDrag] = useState(false)
  const [error, setError] = useState('')
  const browse = useRef<HTMLInputElement>(null)
  const depth = useRef(0)
  function choose(next?: File) {
    if (!next || disabled || generating) return
    if (!/^image\/(jpeg|png|webp|gif|bmp)$/.test(next.type) || next.size > 25 * 1024 * 1024 || next.size < 1) {
      setError('请选择不超过 25 MB 的 JPG、PNG、WebP、GIF 或 BMP 图片。')
      return
    }
    setError('')
    setFile(next)
  }
  async function recrop() {
    if (!original) return
    if (typeof original !== 'string') { setFile(original); return }
    setLoading(true)
    setError('')
    try {
      const { url } = await api<{ url: string }>(`${path}/draft-assets/${encodeURIComponent(original)}?use=fetch`)
      const blob = await directImage(url)
      setFile(new File([blob], 'cover-original', { type: blob.type }))
    } catch { setError('无法读取封面原图，请重试。') }
    finally { setLoading(false) }
  }

  return <>
    <div ref={focused} tabIndex={-1} className={`oa-cover-drop${drag ? ' is-dragging' : ''}`}
      onDragEnter={event => { if (!generating && event.dataTransfer.types.includes('Files')) { event.preventDefault(); depth.current++; setDrag(true) } }}
      onDragOver={event => { if (!generating && event.dataTransfer.types.includes('Files')) { event.preventDefault(); event.dataTransfer.dropEffect = 'copy' } }}
      onDragLeave={() => { depth.current = Math.max(0, depth.current - 1); if (!depth.current) setDrag(false) }}
      onDrop={event => { event.preventDefault(); depth.current = 0; setDrag(false); choose(event.dataTransfer.files[0]) }}>
      <input ref={browse} type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/bmp" hidden disabled={disabled}
        onChange={event => { choose(event.target.files?.[0]); event.target.value = '' }} />
      {generating ? <div className="oa-cover-progress" role="status">
        <strong>{plan?.job?.state === 'settling' ? '正在保存封面' : '正在生成'}</strong>
        <small>{plan?.error ? '正在重新连接…' : cost || '可以继续写作'}</small>
      </div> : <>
        <button className="oa-cover-upload" type="button" disabled={disabled} onClick={() => browse.current?.click()}
          title="点击上传或拖入图片" aria-label={cover ? '重新上传' : '上传封面'}>
          {cover ? <img src={cover} alt="当前封面" referrerPolicy="no-referrer" /> : <CloudUploadOutlined aria-hidden />}
          {!disabled && <span>{drag ? '松开鼠标裁剪图片' : cover ? '重新上传' : <><strong>上传封面</strong></>}</span>}
        </button>
        {cover && original && !disabled && <Button className="oa-cover-recrop" size="small" loading={loading}
          icon={<ScissorOutlined />} onClick={() => void recrop()}>重新裁剪</Button>}
      </>}
    </div>
    {!generating && !disabled && (canSelect || onGenerate) && <div className="oa-cover-actions">
      {canSelect && <Button type="link" size="small" onClick={() => setMaterials(true)}>选择素材</Button>}
      {onGenerate && <Button type="link" size="small" aria-label="AI 生成封面" onClick={onGenerate}>{issue ? '重新生成' : 'AI 生成'}</Button>}
    </div>}
    {!generating && issue && <div className="oa-inline-error" role="alert">{issue} {cost}
      <Button type="link" size="small" onClick={onDismiss}>忽略</Button></div>}
    {error && <Alert type="error" showIcon title={error} />}
    {file && <CoverCrop file={file} onClose={() => setFile(undefined)} onApply={cropped => { onCrop(cropped, file); setFile(undefined) }} />}
    {materials && <CoverMaterials path={path} select={item => { onSelect(item); setMaterials(false) }} close={() => setMaterials(false)} />}
  </>
}

function CoverMaterials({ path, select, close }: { path: ApiPath; select: (item: ContentItem) => void; close: () => void }) {
  const [page, setPage] = useState(1)
  const [result, reload] = useContentList<ContentItem>(contentQuery(`${path}/materials`, { type: 'image' }), path, 'materials', page)
  return <Modal open centered title="选择封面素材" onCancel={close} footer={<Button onClick={close}>取消</Button>} width={740}>
    <ContentList result={result} reload={reload} page={page} setPage={setPage} empty="微信素材库里还没有图片">
      {items => <div className="oa-media-grid">{items.map(item => <button type="button" className="oa-cover-option" key={item.media_id}
        onClick={() => select(item)} title={item.name || '选择封面'}>
        <img src={item.view_url} alt="" loading="lazy" referrerPolicy="no-referrer" /><span>{item.name || '图片素材'}</span>
      </button>)}</div>}
    </ContentList>
  </Modal>
}
