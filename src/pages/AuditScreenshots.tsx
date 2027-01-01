import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Button, Modal, Space } from 'antd'
import { ApiError, errorText, type ApiPath } from '../lib/api'
import { auditScreenshots, downloadScreenshot, type Screenshot, type ScreenshotAction } from '../lib/auditScreenshots'

interface ScreenshotProps {
  base: ApiPath
  versionId: string
  auditId: string
  count: number
  collapsible?: boolean
}

export function AuditScreenshots({ base, versionId, auditId, count, collapsible }: ScreenshotProps) {
  if (!(count > 0) || !auditId || auditId === '0' || !versionId) return null
  const path: ApiPath = `${base}/versions/${versionId}/audits/${auditId}/screenshots`
  return <ScreenshotSection key={`${path}:${count}`} path={path} count={count} collapsible={collapsible} />
}

function ScreenshotSection({ path, count, collapsible }: { path: ApiPath; count: number; collapsible?: boolean }) {
  const [expanded, setExpanded] = useState(false)
  const title = `审核截图（${count}）`
  return <div className="audit-screenshots">
    {collapsible ? <Button type="link" size="small" className="plain-action" aria-expanded={expanded}
      onClick={() => setExpanded(!expanded)}>{title}</Button> : <strong>{title}</strong>}
    {(!collapsible || expanded) && <Gallery path={path} />}
  </div>
}

function accessLost(error: unknown) {
  return error instanceof ApiError && ([401, 403, 404].includes(error.code) || [40101, 40301, 40401].includes(error.subCode ?? 0))
}

// 卡片和列表可以同时展开同一审核单；任一入口发现撤权，都要同步取消该单所有请求。
const revocations = new EventTarget()

function denyAccess(path: ApiPath, error: unknown) {
  revocations.dispatchEvent(new CustomEvent(path, { detail: errorText(error) }))
}

type ImageKind = 'thumbnail' | 'preview'

function Gallery({ path }: { path: ApiPath }) {
  const [items, setItems] = useState<Screenshot[]>([])
  const [selected, setSelected] = useState<number>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(true)
  const [request, setRequest] = useState<{ action: ScreenshotAction; deadline: number; renewal?: number } | null>(() => ({ action: 'ensure', deadline: Date.now() + 30_000 }))
  const openPreview = useRef<number | undefined>(undefined)
  useLayoutEffect(() => { openPreview.current = selected }, [selected])
  const unconfirmedLoads = useRef(new Map<number, Set<ImageKind>>())
  const renewing = useRef(false)
  const [generation, setGeneration] = useState(0)
  const [broken, setBroken] = useState<number[]>([])

  function markBroken(position: number) {
    setBroken(previous => [...previous, position])
    setSelected(current => current === position ? undefined : current)
  }

  useEffect(() => {
    if (!request) return
    const controller = new AbortController()
    const { signal } = controller
    let poll: ReturnType<typeof setTimeout>
    let renewal = request.renewal
    function failure(message: string) {
      renewing.current = false
      if (renewal !== undefined) markBroken(renewal)
      setBusy(false)
      setError(message)
    }
    const timeout = setTimeout(() => {
      controller.abort()
      clearTimeout(poll)
      failure('获取超时')
    }, Math.max(0, request.deadline - Date.now()))
    function stop() {
      controller.abort()
      clearTimeout(poll)
      clearTimeout(timeout)
    }
    function denied(event: Event) {
      stop()
      setRequest(null)
      setItems([])
      setSelected(undefined)
      setBusy(false)
      setError((event as CustomEvent<string>).detail)
    }
    revocations.addEventListener(path, denied)
    async function load(action: ScreenshotAction, pollRead = false) {
      try {
        const result = await auditScreenshots(path, action, signal)
        if (signal.aborted) return
        renewing.current = false
        if (renewal !== undefined) {
          const visible = new Set<ImageKind>(['thumbnail'])
          if (openPreview.current === renewal) visible.add('preview')
          unconfirmedLoads.current.set(renewal, visible)
        } else if (!pollRead) {
          unconfirmedLoads.current.clear()
          setBroken([])
        }
        renewal = undefined
        setBusy(false)
        setItems(result)
        // 签名可能在同一秒内未变化；主动刷新仍需重新加载已损坏的图片。
        if (!pollRead && action === 'read') setGeneration(previous => previous + 1)
        setSelected(position => result.some(i => i.position === position && i.status === 'ready' && i.preview_url) ? position : undefined)
        if (result.some(i => i.status === 'pending')) {
          poll = setTimeout(() => void load('read', true), 2000)
        } else {
          clearTimeout(timeout)
        }
      } catch (e) {
        if (signal.aborted) return
        clearTimeout(timeout)
        if (accessLost(e)) denyAccess(path, e)
        else failure(errorText(e))
      }
    }
    void load(request.action)
    return () => { stop(); revocations.removeEventListener(path, denied) }
  }, [path, request])

  function reload(action: ScreenshotAction, renewal?: number) {
    setBusy(true)
    setError('')
    const pending = items.some(item => item.status === 'pending')
    setRequest({ action, renewal, deadline: renewal && pending && request ? request.deadline : Date.now() + 30_000 })
  }

  function imageFailed(position: number, kind: ImageKind) {
    if (busy || renewing.current) return
    if (unconfirmedLoads.current.get(position)?.has(kind)) {
      markBroken(position)
    } else {
      renewing.current = true
      reload('read', position)
    }
  }
  const available = items.filter(i => i.status === 'ready' && i.preview_url && !broken.includes(i.position))
  const index = available.findIndex(i => i.position === selected)
  return <>
    <div className="audit-screenshot-list">
      {!items.length && busy && <span role="status">获取中</span>}
      {items.map(item => <div key={item.position} className="audit-screenshot-item">
        {item.status === 'pending' ? <span role="status">获取中</span> :
          available.includes(item) ? <button type="button" onClick={() => setSelected(item.position)}>
            <img key={generation} src={item.preview_url} alt={`审核截图 ${item.position}`} referrerPolicy="no-referrer"
              onLoad={() => unconfirmedLoads.current.get(item.position)?.delete('thumbnail')}
              onError={() => imageFailed(item.position, 'thumbnail')} />
          </button> : <span className="account-action-error">获取失败 · <Button type="link" className="plain-action" size="small"
            disabled={busy} onClick={() => reload(item.status === 'failed' ? item.position : 'read')}>重试</Button></span>}
      </div>)}
    </div>
    {error && <div role="alert" className="account-action-error">{error} <Button type="link" size="small" className="plain-action"
      onClick={() => reload(items.length ? 'read' : 'ensure')}>刷新</Button></div>}
    {index >= 0 && <Preview key={selected} path={path} items={available} index={index} select={setSelected}
      generation={generation} onLoad={() => unconfirmedLoads.current.get(available[index].position)?.delete('preview')}
      onError={() => imageFailed(available[index].position, 'preview')} />}
  </>
}

function Preview({ path, items, index, select, generation, onLoad, onError }: {
  path: ApiPath; items: Screenshot[]; index: number; generation: number; select: (position?: number) => void
  onLoad: () => void; onError: () => void
}) {
  const item = items[index]
  const [zoom, setZoom] = useState(100)
  const [downloading, setDownloading] = useState(false)
  const [error, setError] = useState('')
  const downloadRequest = useRef<AbortController | null>(null)
  useEffect(() => {
    const abort = () => downloadRequest.current?.abort()
    revocations.addEventListener(path, abort)
    return () => { abort(); revocations.removeEventListener(path, abort) }
  }, [path])
  async function download() {
    const controller = new AbortController()
    downloadRequest.current = controller
    setDownloading(true)
    setError('')
    try {
      await downloadScreenshot(path, item, controller.signal)
    } catch (e) {
      if (controller.signal.aborted) return
      if (accessLost(e)) denyAccess(path, e)
      else setError('下载失败，请重试。')
    } finally {
      if (!controller.signal.aborted) setDownloading(false)
    }
  }
  return <Modal centered open width={880} title="审核截图" onCancel={() => select()} footer={<Space>
    {items.length > 1 && <>
      <Button disabled={index === 0} onClick={() => select(items[index - 1].position)}>上一张</Button>
      <span>{index + 1} / {items.length}</span>
      <Button disabled={index === items.length - 1} onClick={() => select(items[index + 1].position)}>下一张</Button>
    </>}
    <Button disabled={zoom <= 25} onClick={() => setZoom(zoom - 25)}>缩小</Button>
    <Button disabled={zoom >= 400} onClick={() => setZoom(zoom + 25)}>放大</Button>
    <Button loading={downloading} onClick={() => void download()}>下载</Button>
    <Button onClick={() => select()}>关闭</Button>
  </Space>}>
    <div className="audit-screenshot-preview">
      <img key={generation} src={item.preview_url} alt={`审核截图 ${item.position} 原图`} referrerPolicy="no-referrer"
        style={{ width: `${zoom}%`, height: `${zoom}%` }} onLoad={onLoad} onError={onError} />
    </div>
    {error && <div role="alert" className="account-action-error">{error}</div>}
  </Modal>
}
