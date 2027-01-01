import { api, directImage, type ApiPath } from './api'

export interface Screenshot {
  position: number
  status: 'pending' | 'ready' | 'failed'
  preview_url?: string
  fetch_url?: string
}

export type ScreenshotAction = 'ensure' | 'read' | number

export async function auditScreenshots(path: ApiPath, action: ScreenshotAction, signal: AbortSignal) {
  const suffix = action === 'ensure' ? '/ensure' : action === 'read' ? '' : `/${action}/retry`
  const { items } = await api<{ items: Screenshot[] }>(`${path}${suffix}`, {
    signal, cache: 'no-store',
    ...(suffix && { method: 'POST', body: {}, headers: { 'X-Workspace-Request': '1' } }),
  })
  signal.throwIfAborted()
  return items
}

export async function downloadScreenshot(path: ApiPath, item: Screenshot, signal: AbortSignal) {
  let blob: Blob
  try {
    if (!item.fetch_url) throw Error()
    blob = await directImage(item.fetch_url, signal)
  } catch {
    signal.throwIfAborted()
    const items = await auditScreenshots(path, 'read', signal)
    const fresh = items.find(i => i.position === item.position && i.status === 'ready')
    if (!fresh?.fetch_url) throw Error()
    blob = await directImage(fresh.fetch_url, signal)
  }
  signal.throwIfAborted()
  const link = document.createElement('a')
  const extension = blob.type.split(';')[0].split('/')[1]
  link.download = `审核截图-${item.position}.${extension === 'jpeg' ? 'jpg' : extension}`
  link.href = URL.createObjectURL(blob)
  try { link.click() } finally { setTimeout(() => URL.revokeObjectURL(link.href), 1000) }
}
