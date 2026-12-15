import { CloseOutlined, PictureOutlined, ThunderboltOutlined } from '@ant-design/icons'
import { Alert, Button, Checkbox, Input, Modal, Select, Space } from 'antd'
import { useRef, useState } from 'react'
import type { AIRequest } from '../../lib/officialAi'
import { errorText } from '../../lib/api'
import { useObjectURL } from './CoverCrop'
import { AiThinking } from './AiThinking'
import { thumbnail } from './articleArt'
import { buildBrief, type SourceImage, type Turn } from './guidedCompose'
import type { AiEditingState } from './useAiEditing'

function SourceRow({ image, disabled, allowCover, update, remove }: {
  image: SourceImage; disabled: boolean; allowCover: boolean
  update: (change: Partial<SourceImage>) => void; remove: () => void
}) {
  const src = useObjectURL(image.file)
  return <div className="oa-source-row">
    <img src={src} alt={image.file.name} />
    <Select aria-label="图片用途" disabled={disabled} value={image.role} onChange={role => update({ role })}
      options={[{ value: 'body', label: '正文配图' }, { value: 'end', label: '文末图片' },
        { value: 'cover', label: '封面背景', disabled: !allowCover }]} />
    <Input aria-label="图片说明" placeholder="图片说明（选填）" maxLength={120} disabled={disabled}
      value={image.caption} onChange={e => update({ caption: e.target.value })} />
    <Button type="text" icon={<CloseOutlined />} aria-label="移除图片" disabled={disabled} onClick={remove} />
  </div>
}

export function ComposeDialog({ state, hasCover, onClose, onStop, onSubmit }: {
  state?: AiEditingState; hasCover: boolean; onClose: () => void; onStop: () => void
  onSubmit: (request: AIRequest, images: SourceImage[], onQuestion: (text: string) => void) => Promise<boolean>
}) {
  const [turns, setTurns] = useState<Turn[]>([])
  const [answer, setAnswer] = useState('')
  const [images, setImages] = useState<SourceImage[]>([])
  const [vision, setVision] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const picker = useRef<HTMLInputElement>(null)
  const running = state?.status === 'running'
  const question = turns.at(-1)?.question
  const canSend = !!answer.trim() || !!question && vision && !!images.length

  function add(files: File[]) {
    if (!files.length) return
    if (files.length + images.length > 4) { setError('一次创作最多添加 4 张图片。'); return }
    if (files.some(file => !['image/jpeg', 'image/png'].includes(file.type) || file.size > 10 * 1024 * 1024)) {
      setError('请使用不超过 10 MB 的 JPG 或 PNG 图片。')
      return
    }
    setError('')
    setImages([...images, ...files.map(file => ({ file, caption: '', role: 'body' as const }))])
  }

  async function submit(direct: boolean) {
    if (busy || (!canSend && !(direct && question))) return
    setBusy(true)
    setError('')
    try {
      const request = buildBrief(turns, answer, images, direct)
      if (vision && images.length) request.image_previews = await Promise.all(images.map(image => thumbnail(image.file)))
      await onSubmit(request, images, text => {
        setTurns(previous => [...previous, { answer: answer.trim(), question: text }])
        setAnswer('')
      })
    } catch (cause) { setError(errorText(cause)) }
    finally { setBusy(false) }
  }

  return <Modal open centered width={620} title="AI 成稿" onCancel={onClose} closable={!busy} keyboard={!busy}
    mask={{ closable: !busy }} footer={<Space>
      <Button disabled={busy} onClick={onClose}>取消</Button>
      {question && <Button disabled={busy} onClick={() => void submit(true)}>按现有资料写</Button>}
      <Button icon={<ThunderboltOutlined />} type="primary" loading={busy} disabled={!canSend}
        onClick={() => void submit(false)}>{question ? '继续创作' : '开始创作'}</Button>
    </Space>}>
    <div className="oa-brief">
      {turns.map((turn, i) => <div key={i} className="oa-brief-turn">
        <p>{turn.answer}</p>
        <div><strong>AI 编辑</strong>{turn.question}</div>
      </div>)}
      <label className="oa-ai-prompt-label">{question ? '补充资料' : '今天想写点什么？'}
        <Input.TextArea key={turns.length} autoFocus autoSize={{ minRows: question ? 2 : 4, maxRows: 6 }}
          placeholder={question ? '像聊天一样回答就好，也可以再添加图片' : '例如，帮我给刚开发的「下单前」小程序写一篇推广文，语气轻松一点。'}
          value={answer} disabled={busy} onChange={e => setAnswer(e.target.value)}
          onPaste={event => {
            if (event.clipboardData.files.length) { event.preventDefault(); add(Array.from(event.clipboardData.files)) }
          }}
          onKeyDown={e => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) {
              e.preventDefault()
              void submit(false)
            }
          }} />
      </label>
      <Space>
        <input type="file" accept="image/png,image/jpeg" multiple hidden ref={picker}
          onChange={e => { add(Array.from(e.target.files ?? [])); e.target.value = '' }} />
        <Button icon={<PictureOutlined />} disabled={busy || images.length >= 4} onClick={() => picker.current?.click()}>添加图片</Button>
        <span className="subtle">可直接粘贴 · JPG / PNG · 每张 10 MB 以内 · {images.length}/4</span>
      </Space>
      {images.map((image, i) => <SourceRow key={i} image={image} disabled={busy}
        allowCover={!hasCover && !images.some(item => item !== image && item.role === 'cover')}
        update={change => setImages(images.map(item => item === image ? { ...image, ...change } : item))}
        remove={() => { setImages(images.filter(item => item !== image)); if (images.length === 1) setVision(false) }} />)}
      {!!images.length && <div>
        <Checkbox checked={vision} disabled={busy} onChange={e => setVision(e.target.checked)}>让写作模型识图</Checkbox>
        <div className="subtle">{vision ? '每轮会发送所有图片的缩略图，需要模型支持识图，可能增加点数消耗。' : '只按图片说明安排位置。小程序码建议选「文末图片」。'}</div>
      </div>}
      <div className="subtle">资料不足时会先追问。每轮按模型用量计点。自动排版，{hasCover ? '保留已有封面' : '制作标题封面'}，没有正文图时制作重点卡片。</div>
      {running && <AiThinking label="整理资料" line={state.thinking} credit={state.credit} stop={onStop} />}
      {error && <Alert type="error" showIcon title={error} />}
      {state?.status === 'error' && <Alert type="error" showIcon title={state.message}
        description={vision ? '如果当前模型不支持识图，请关闭识图并填写图片说明后重试。' : undefined} />}
    </div>
  </Modal>
}
