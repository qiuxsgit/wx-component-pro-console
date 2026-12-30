export type ApiPath = `/${string}`

interface Envelope<T> {
  code: number
  data: T
  subCode?: number
  message?: string
  requestId?: string
}

export class ApiError extends Error {
  constructor(message: string, readonly code: number, readonly subCode?: number, readonly requestId?: string) {
    super(message)
  }
}

interface Options extends Omit<RequestInit, 'body'> {
  body?: object
}

function workspaceRequest(path: ApiPath, { body, ...options }: Options = {}) {
  const headers = new Headers(options.headers)
  const form = body instanceof FormData
  if (body !== undefined && !form) headers.set('Content-Type', 'application/json')
  const privacy = path.endsWith('/privacy') || path.endsWith('/privacy/file')
  if ((privacy || path.includes('/mini-program-registrations') || path.includes('/analytics/') || path.includes('/filing') || path.includes('/open-account/') || path.includes('/open-accounts/') || path.includes('/projects') || path.includes('/mcp-tokens') || path.includes('/mcp-confirmations/') || path.includes('/access-keys') || path.includes('/access-key-policies') || path.includes('/content/') || path.includes('/menu/') || path.includes('/auto-reply') || path.includes('/categories/') || path.includes('/basic-info/')) && options.method && options.method !== 'GET') headers.set('X-Workspace-Request', '1')
  return fetch(`/api/v1${path}`, {
    ...options,
    credentials: 'same-origin',
    headers,
    body: form ? body : body === undefined ? undefined : JSON.stringify(body),
  })
}

export async function api<T>(path: ApiPath, options?: Options): Promise<T> {
  const response = await workspaceRequest(path, options)
  return readWorkspaceEnvelope<T>(path, response, options?.signal)
}

async function readWorkspaceEnvelope<T>(path: ApiPath, response: Response, signal?: AbortSignal | null) {
  try {
    return await readEnvelope<T>(response)
  } catch (error) {
    const id = path.match(/^\/tenants\/(\d+)\/analytics\//)?.[1]
    if (id && !signal?.aborted && typeof window !== 'undefined' && error instanceof ApiError &&
      (error.code === 403 || error.subCode === 40301 || error.subCode === 40401)) {
      window.dispatchEvent(new CustomEvent('workspace-analytics-forbidden', { detail: id }))
    }
    throw error
  }
}

export async function postEventStream(path: ApiPath, body: object, signal: AbortSignal, onEvent: (value: unknown) => void, headers?: HeadersInit) {
  const response = await workspaceRequest(path, { method: 'POST', body, signal, headers })
  return readEvents(path, response, signal, onEvent, 'AI')
}

export async function analyticsEvents(path: ApiPath, method: 'GET' | 'POST', signal: AbortSignal, onEvent: (value: unknown) => void) {
  const response = await workspaceRequest(path, { method, signal, body: method === 'POST' ? {} : undefined,
    headers: { Accept: 'text/event-stream' } })
  return readEvents(path, response, signal, onEvent, '同步进度')
}

async function readEvents(path: ApiPath, response: Response, signal: AbortSignal, onEvent: (value: unknown) => void, source: string) {
  const contentType = response.headers.get('Content-Type')
  const sse = contentType?.startsWith('text/event-stream')
  if (!response.ok || (!sse && !contentType?.startsWith('application/x-ndjson'))) {
    await readWorkspaceEnvelope(path, response, signal)
    throw new ApiError(source + '返回了无法读取的响应。', 502)
  }
  const reader = response.body?.getReader()
  if (!reader) throw new ApiError(source + '连接已中断，请重试。', 502)
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let pending = ''
  let data = ''
  const maxLength = 256 * 1024
  function accept(raw: string) {
    if (raw.length > maxLength) throw new ApiError(source + '返回的内容过长。', 502)
    const line = raw.replace(/\r$/, '')
    if (!sse) {
      if (line.trim()) onEvent(JSON.parse(line) as unknown)
    } else if (line.startsWith('data:')) {
      data += line.slice(5).replace(/^ /, '') + '\n'
      if (data.length > maxLength) throw new ApiError(source + '返回的内容过长。', 502)
    } else if (!line && data) {
      onEvent(JSON.parse(data) as unknown)
      data = ''
    }
  }
  try {
    for (;;) {
      const { value, done } = await reader.read()
      signal.throwIfAborted()
      if (done) {
        const trailing = pending + decoder.decode()
        if (!sse) accept(trailing)
        break
      }
      const lines = (pending + decoder.decode(value, { stream: true })).split('\n')
      pending = lines.pop() ?? ''
      for (const line of lines) accept(line)
      if (pending.length > maxLength) throw new ApiError(source + '返回的内容过长。', 502)
    }
  } catch (cause) {
    if (cause instanceof ApiError || signal.aborted) throw cause
    throw new ApiError(source + '连接已中断，请重试。', 502)
  } finally {
    void reader.cancel().catch(() => undefined)
    reader.releaseLock()
  }
}

export async function imageApi(path: ApiPath, options?: Pick<RequestInit, 'signal' | 'cache'>): Promise<Blob> {
  const response = await fetch(`/api/v1${path}`, { credentials: 'same-origin', ...options })
  if (response.ok && response.headers.get('Content-Type')?.startsWith('image/')) return response.blob()
  await readEnvelope(response)
  throw new ApiError('暂时无法读取二维码。', response.status)
}

export async function getSiteBrand(signal: AbortSignal) {
  const response = await fetch('/api/public/v1/site', { credentials: 'omit', cache: 'no-store', signal })
  return readEnvelope<{ show_agency_ads?: boolean; public_url?: string; integration_origin?: string; console_url?: string; project_mcp_origin?: string; platform_name: string; icon_url: string | null; wechat_name: string; wechat_guide: string; wechat_qrcode_url: string | null }>(response, false)
}

async function readEnvelope<T>(response: Response, notifySession = true): Promise<T> {
  if (response.status === 413) throw new ApiError('文件超过上传大小限制，请选择较小的文件。', 413)
  if (!response.headers.get('Content-Type')?.includes('application/json')) {
    if (notifySession && response.status === 401 && typeof window !== 'undefined') window.dispatchEvent(new Event('workspace-session-expired'))
    throw new ApiError('暂时无法连接，请稍后再试。', response.status)
  }
  const envelope = await response.json() as Envelope<T>
  if (!response.ok || (envelope.code !== 200 && envelope.code !== 201)) {
    const error = new ApiError(envelope.message ?? '操作失败，请稍后再试。', envelope.code, envelope.subCode, envelope.requestId)
    if (notifySession && envelope.subCode === 40101 && typeof window !== 'undefined') {
      window.dispatchEvent(new Event('workspace-session-expired'))
    }
    throw error
  }
  return envelope.data
}

export function errorText(error: unknown): string {
  return error instanceof ApiError ? error.message : '暂时无法连接，请稍后再试。'
}

export interface UploadForm {
  provider: 'gfs' | 'oss'
  url: string
  fields: Record<string, string>
  ticket: string
}

export async function directUpload(form: UploadForm, file: File, signal?: AbortSignal) {
  const body = new FormData()
  for (const [key, value] of Object.entries(form.fields)) body.append(key, value)
  body.append('file', file)
  const response = await fetch(form.url, { method: 'POST', credentials: 'omit', body, signal })
  const failed = new ApiError(file.type === 'video/mp4' ? '视频直传失败，请重新选择视频再试。' : '图片直传失败，请重新选择图片再试。', 502)
  if (!response.ok) throw failed
  if (form.provider === 'oss') return form.fields.key
  // GFS may return a JSON number beyond Number.MAX_SAFE_INTEGER.
  const raw = await response.text()
  const result = JSON.parse(raw.replace(/("val"\s*:\s*)(\d+)/, '$1"$2"'))
  if (result.code !== 0 || !/^[1-9]\d*$/.test(result.data?.val)) throw failed
  return String(result.data.val)
}

export async function directImage(url: string, signal?: AbortSignal) {
  const response = await fetch(url, { credentials: 'omit', redirect: 'error', signal })
  if (!response.ok || !response.headers.get('content-type')?.startsWith('image/')) {
    throw new ApiError('图片读取失败，请刷新重试。', 502)
  }
  return response.blob()
}
