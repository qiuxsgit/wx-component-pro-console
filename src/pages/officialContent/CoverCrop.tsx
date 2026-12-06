import { Alert, Button, Modal, Segmented } from 'antd'
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { corners, fitCrop, moveCrop, resizeCrop, scaleCrop, type Corner, type Crop, type ImageSize } from './cropGeometry'

export function useObjectURL(file?: File) {
  const [current, setCurrent] = useState<{ file: File; url: string }>()
  useEffect(() => {
    if (!file) return
    const url = URL.createObjectURL(file)
    setCurrent({ file, url })
    return () => URL.revokeObjectURL(url)
  }, [file])
  return current?.file === file ? current?.url : undefined
}

export function CoverCrop({ file, onApply, onClose }: { file: File; onApply: (file: File) => void; onClose: () => void }) {
  const [ratio, setRatio] = useState(2.35)
  const [size, setSize] = useState<ImageSize>()
  const [crop, setCrop] = useState<Crop>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const image = useRef<HTMLImageElement>(null)
  const drag = useRef<{ startX: number; startY: number; crop: Crop; scale: number; corner?: Corner }>(null)
  const url = useObjectURL(file)

  function start(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || !crop || !size || !image.current) return
    event.preventDefault()
    event.currentTarget.focus()
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { startX: event.clientX, startY: event.clientY, crop,
      scale: size.width / image.current.getBoundingClientRect().width, corner: (event.target as HTMLElement).dataset.corner as Corner | undefined }
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const state = drag.current
    if (!state || !size) return
    const dx = (event.clientX - state.startX) * state.scale
    const dy = (event.clientY - state.startY) * state.scale
    setCrop(state.corner ? resizeCrop(state.crop, size, state.corner, dx, dy) : moveCrop(state.crop, size, dx, dy))
  }

  function keyboard(event: KeyboardEvent<HTMLDivElement>) {
    if (!size || !crop) return
    const step = size.width * (event.shiftKey ? 0.035 : 0.01)
    const offsets: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }
    const offset = offsets[event.key]
    if (offset) { event.preventDefault(); setCrop(moveCrop(crop, size, ...offset)) }
    if (event.key === '+' || event.key === '=' || event.key === '-') {
      event.preventDefault()
      setCrop(scaleCrop(crop, size, event.key === '-' ? 0.9 : 1.1))
    }
  }

  function confirm() {
    if (!image.current || !crop) return
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(Math.min(crop.width, 1920)))
    canvas.height = Math.max(1, Math.round(canvas.width * crop.height / crop.width))
    const context = canvas.getContext('2d')
    if (!context) { setError('无法裁剪这张图片，请选择其他图片。'); return }
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(image.current, crop.x, crop.y, crop.width, crop.height, 0, 0, canvas.width, canvas.height)
    setBusy(true)
    canvas.toBlob(blob => {
      setBusy(false)
      if (!blob) { setError('无法生成裁剪图片，请重试。'); return }
      onApply(new File([blob], 'cover.jpg', { type: 'image/jpeg' }))
    }, 'image/jpeg', 0.94)
  }

  return <Modal open centered width={820} title="裁剪封面" onCancel={() => { if (!busy) onClose() }}
    okText="使用裁剪结果" cancelText="取消" onOk={confirm} okButtonProps={{ disabled: !crop }} confirmLoading={busy}>
    <div className="oa-crop-toolbar"><Segmented value={ratio} options={[{ label: '横版 2.35∶1', value: 2.35 }, { label: '方形 1∶1', value: 1 }]}
      onChange={value => { setRatio(value); if (size) setCrop(fitCrop(size, value)) }} />
      <Button size="small" disabled={!size} onClick={() => { if (size) setCrop(fitCrop(size, ratio)) }}>重置选框</Button></div>
    <div className="oa-crop-stage">
      <div className="oa-crop-image">
        {url && <img ref={image} src={url} alt="待裁剪的封面原图" draggable={false} onLoad={event => {
          const dimensions = { width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight }
          setSize(dimensions); setCrop(fitCrop(dimensions, ratio))
        }} onError={() => setError('无法读取图片，请换一张图片。')} />}
        {size && crop && <div className="oa-crop-box" role="group" aria-label="裁剪选框，方向键移动，加减键调整大小" tabIndex={0}
          style={{ left: `${crop.x / size.width * 100}%`, top: `${crop.y / size.height * 100}%`,
            width: `${crop.width / size.width * 100}%`, height: `${crop.height / size.height * 100}%` }}
          onPointerDown={start} onPointerMove={move} onPointerUp={() => { drag.current = null }} onPointerCancel={() => { drag.current = null }} onKeyDown={keyboard}>
          {corners.map(corner => <span key={corner} data-corner={corner} className={`oa-crop-handle oa-crop-${corner}`} />)}
        </div>}
      </div>
    </div>
    <p className="oa-crop-help subtle">拖动选框移动，拖动四角缩放。键盘可用方向键移动、加减键缩放。</p>
    {error && <Alert type="error" showIcon title={error} />}
  </Modal>
}
