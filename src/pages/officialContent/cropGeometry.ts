export interface ImageSize { width: number; height: number }
export interface Crop extends ImageSize { x: number; y: number }
export type Corner = 'nw' | 'ne' | 'sw' | 'se'
export const corners: Corner[] = ['nw', 'ne', 'sw', 'se']

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))

export function fitCrop(bounds: ImageSize, ratio: number): Crop {
  const width = Math.min(bounds.width, bounds.height * ratio)
  const height = width / ratio
  return { x: (bounds.width - width) / 2, y: (bounds.height - height) / 2, width, height }
}

export function moveCrop(crop: Crop, bounds: ImageSize, dx: number, dy: number): Crop {
  return { ...crop, x: clamp(crop.x + dx, 0, bounds.width - crop.width), y: clamp(crop.y + dy, 0, bounds.height - crop.height) }
}

export function resizeCrop(crop: Crop, bounds: ImageSize, corner: Corner, dx: number, dy: number): Crop {
  const horizontal = corner.endsWith('w') ? -1 : 1
  const vertical = corner.startsWith('n') ? -1 : 1
  const ratio = crop.width / crop.height
  const anchorX = horizontal < 0 ? crop.x + crop.width : crop.x
  const anchorY = vertical < 0 ? crop.y + crop.height : crop.y
  const maxWidth = Math.min(horizontal < 0 ? anchorX : bounds.width - anchorX, (vertical < 0 ? anchorY : bounds.height - anchorY) * ratio)
  const delta = (horizontal * dx + vertical * dy / ratio) / (1 + 1 / (ratio * ratio))
  const width = clamp(crop.width + delta, Math.min(maxWidth, bounds.width * 0.08), maxWidth)
  const height = width / ratio
  return { x: horizontal < 0 ? anchorX - width : anchorX, y: vertical < 0 ? anchorY - height : anchorY, width, height }
}

export function scaleCrop(crop: Crop, bounds: ImageSize, scale: number): Crop {
  const limit = fitCrop(bounds, crop.width / crop.height)
  const width = clamp(crop.width * scale, limit.width * 0.08, limit.width)
  const height = width * crop.height / crop.width
  return moveCrop({ ...crop, width, height }, bounds, (crop.width - width) / 2, (crop.height - height) / 2)
}
