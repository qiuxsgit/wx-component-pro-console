import { FileImageOutlined, PlusOutlined, UploadOutlined } from '@ant-design/icons'
import { Alert, Button, Modal, Space } from 'antd'
import { useRef, useState } from 'react'
import type { ApiPath } from '../../lib/api'
import { contentQuery, type ContentItem } from '../../lib/officialContent'
import { ContentList, useContentList } from './ContentList'
import { CoverCrop } from './CoverCrop'

export function CoverPicker({ path, cover, onCrop, onSelect, focused, disabled = false, canSelect = true, onGenerate, generationNeedsSave,
  generated, onDismissGenerated }: {
  path: ApiPath; cover?: string; onCrop: (file: File) => void; onSelect: (item: ContentItem) => void
  focused: React.RefObject<HTMLDivElement | null>
  disabled?: boolean; canSelect?: boolean
  onGenerate?: () => void; generationNeedsSave?: boolean; generated?: File; onDismissGenerated?: () => void
}) {
  const [file, setFile] = useState<File>()
  const [materials, setMaterials] = useState(false)
  const [drag, setDrag] = useState(false)
  const [error, setError] = useState('')
  const browse = useRef<HTMLInputElement>(null)
  const depth = useRef(0)
  function choose(next?: File) {
    if (!next || disabled) return
    if (!/^image\/(jpeg|png|webp|gif|bmp)$/.test(next.type) || next.size > 25 * 1024 * 1024 || next.size < 1) {
      setError('请选择不超过 25 MB 的 JPG、PNG、WebP、GIF 或 BMP 图片。')
      return
    }
    setError('')
    setFile(next)
  }
  return <>
    <div ref={focused} tabIndex={-1} className={`oa-cover-drop${drag ? ' is-dragging' : ''}`}
      onDragEnter={event => { if (event.dataTransfer.types.includes('Files')) { event.preventDefault(); depth.current++; setDrag(true) } }}
      onDragOver={event => { if (event.dataTransfer.types.includes('Files')) { event.preventDefault(); event.dataTransfer.dropEffect = 'copy' } }}
      onDragLeave={() => { depth.current = Math.max(0, depth.current - 1); if (!depth.current) setDrag(false) }}
      onDrop={event => { event.preventDefault(); depth.current = 0; setDrag(false); choose(event.dataTransfer.files[0]) }}>
      <input ref={browse} type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/bmp" hidden disabled={disabled}
        onChange={event => { choose(event.target.files?.[0]); event.target.value = '' }} />
      {cover ? <img src={cover} alt="当前封面" referrerPolicy="no-referrer" /> :
        <><FileImageOutlined aria-hidden /><span className="subtle">{drag ? '松开鼠标裁剪图片' : '也可以拖入图片'}</span></>}
      {!disabled && <Space size={6} wrap>
        {onGenerate && <Button size="small" type="link" disabled={generationNeedsSave} onClick={onGenerate}>AI 生成封面</Button>}
        <Button size="small" icon={<UploadOutlined aria-hidden />} onClick={() => browse.current?.click()}>{cover ? '重新上传' : '上传封面'}</Button>
        {canSelect && <Button size="small" icon={<PlusOutlined aria-hidden />} onClick={() => setMaterials(true)}>选择素材</Button>}
      </Space>}
      {!disabled && !cover && generationNeedsSave && <span className="subtle">保存草稿后可单独使用 AI 生图</span>}
    </div>
    {error && <Alert type="error" showIcon title={error} />}
    {file && <CoverCrop file={file} onClose={() => setFile(undefined)} onApply={cropped => { onCrop(cropped); setFile(undefined) }} />}
    {generated && <CoverCrop file={generated} onClose={() => onDismissGenerated?.()}
      onApply={cropped => { onCrop(cropped); onDismissGenerated?.() }} />}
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
