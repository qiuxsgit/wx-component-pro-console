import { useEffect, useRef, useState } from 'react'

export function AvatarCrop({ file, onChange, disabled }: {
  file: File
  disabled: boolean
  onChange: (canvas: HTMLCanvasElement | null) => void
}) {
  const preview = useRef<HTMLCanvasElement>(null)
  const [image, setImage] = useState<HTMLImageElement>()
  const [failed, setFailed] = useState(false)
  const [zoom, setZoom] = useState(1)
  const [x, setX] = useState(50)
  const [y, setY] = useState(50)

  useEffect(() => {
    const url = URL.createObjectURL(file)
    const source = new Image()
    source.onload = () => setImage(source)
    source.onerror = () => setFailed(true)
    source.src = url
    return () => {
      source.onload = source.onerror = null
      URL.revokeObjectURL(url)
    }
  }, [file])

  useEffect(() => {
    const canvas = preview.current
    if (!canvas || !image) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const side = Math.min(image.naturalWidth, image.naturalHeight) / zoom
    const size = Math.min(640, Math.max(1, Math.round(side)))
    canvas.width = canvas.height = size
    ctx.drawImage(image, (image.naturalWidth - side) * x / 100, (image.naturalHeight - side) * y / 100,
      side, side, 0, 0, size, size)
    onChange(canvas)
    return () => onChange(null)
  }, [image, zoom, x, y, onChange])

  if (failed) return <p role="alert">无法读取图片，请更换文件。</p>
  return <div style={{ display: 'flex', alignItems: 'center', gap: 24, marginTop: 16 }}>
    <canvas ref={preview} aria-label="头像裁剪预览" style={{ width: 176, height: 176, borderRadius: 12, border: '1px solid var(--line)' }} />
    <div style={{ display: 'grid', gap: 12 }}>
      <label style={{ display: 'flex', gap: 12 }}>缩放 <input type="range" disabled={disabled} min="1" max="4" step="0.01" value={zoom} onChange={e => setZoom(+e.target.value)} /></label>
      <label style={{ display: 'flex', gap: 12 }}>水平 <input type="range" disabled={disabled} value={x} onChange={e => setX(+e.target.value)} /></label>
      <label style={{ display: 'flex', gap: 12 }}>垂直 <input type="range" disabled={disabled} value={y} onChange={e => setY(+e.target.value)} /></label>
    </div>
  </div>
}
