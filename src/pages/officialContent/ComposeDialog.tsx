import { CloseOutlined, PictureOutlined } from '@ant-design/icons'
import { Alert, Button, Checkbox, Input, Modal, Select, Space } from 'antd'
import { useRef, useState } from 'react'
import { useObjectURL } from './CoverCrop'
import { imageError, type SourceImage } from './guidedCompose'

function SourceRow({ image, compose, allowCover, update, remove }: {
  image: SourceImage; compose: boolean; allowCover: boolean
  update: (change: Partial<SourceImage>) => void; remove: () => void
}) {
  const src = useObjectURL(image.file)
  return <div className={'oa-source-row' + (compose ? '' : ' is-reference')}>
    <img src={src} alt={image.file.name} />
    {compose && <Select aria-label="图片用途" value={image.role} onChange={role => update({ role })}
      options={[{ value: 'body', label: '正文配图' }, { value: 'end', label: '文末图片' },
        { value: 'cover', label: '封面背景', disabled: !allowCover }]} />}
    <Input aria-label="图片说明" placeholder="图片说明（选填）" maxLength={120}
      value={image.caption} onChange={e => update({ caption: e.target.value })} />
    <Button type="text" icon={<CloseOutlined />} aria-label="移除图片" onClick={remove} />
  </div>
}

export function ComposeDialog({ images, vision, compose, hasCover, onClose, onChange }: {
  images: SourceImage[]; vision: boolean; compose: boolean; hasCover: boolean; onClose: () => void
  onChange: (images: SourceImage[], vision: boolean) => void
}) {
  const picker = useRef<HTMLInputElement>(null)
  const [error, setError] = useState('')

  function add(files: File[]) {
    const issue = imageError(images, files)
    setError(issue)
    if (!issue) onChange([...images, ...files.map(file => ({ file, caption: '', role: 'body' as const }))], vision)
  }

  return <Modal open centered title={compose ? '成稿素材' : '图片素材'} width={600} onCancel={onClose} footer={<Button type="primary" onClick={onClose}>完成</Button>}>
    <div className="oa-brief" onPaste={event => {
      if (event.clipboardData.files.length) { event.preventDefault(); add(Array.from(event.clipboardData.files)) }
    }}>
      <Space>
        <input type="file" accept="image/png,image/jpeg" multiple hidden ref={picker}
          onChange={event => { add(Array.from(event.target.files ?? [])); event.target.value = '' }} />
        <Button icon={<PictureOutlined />} disabled={images.length >= 4} onClick={() => picker.current?.click()}>添加图片</Button>
        <span className="subtle">可直接粘贴 · JPG / PNG · 每张 10 MB 以内 · {images.length}/4</span>
      </Space>
      {images.map((image, i) => <SourceRow key={i} image={image} compose={compose}
        allowCover={!hasCover && !images.some(item => item !== image && item.role === 'cover')}
        update={change => onChange(images.map(item => item === image ? { ...image, ...change } : item), vision)}
        remove={() => onChange(images.filter(item => image !== item), images.length > 1 && vision)} />)}
      {!!images.length && <div>
        <Checkbox checked={vision} onChange={e => onChange(images, e.target.checked)}>让写作模型识图</Checkbox>
        <p className="subtle">{vision ? '每轮会发送所有图片的缩略图，需要模型支持识图，可能增加点数消耗。' : compose ? '只按图片说明安排位置。小程序码建议选文末图片。' : '写作时只参考图片说明，也可以在输入框中选择看图写文案。'}</p>
      </div>}
      {error && <Alert type="error" showIcon title={error} />}
    </div>
  </Modal>
}

export function ImageAttachment({ image, index, disabled, onOpen, onRemove }: {
  image: SourceImage; index: number; disabled: boolean; onOpen: () => void; onRemove: () => void
}) {
  const src = useObjectURL(image.file)
  return <div className="oa-chat-photo">
    <button type="button" disabled={disabled} onClick={onOpen} aria-label={'编辑图片 ' + (index + 1)}>
      <img src={src} alt={image.caption || image.file.name} />
    </button>
    <button type="button" disabled={disabled} onClick={onRemove} aria-label={'移除图片 ' + (index + 1)}><CloseOutlined /></button>
  </div>
}
