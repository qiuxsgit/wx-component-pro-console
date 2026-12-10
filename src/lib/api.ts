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
  if (path.includes('/content/') && options.method && options.method !== 'GET') headers.set('X-Workspace-Request', '1')
  return fetch(`/api/v1${path}`, {
    ...options,
    credentials: 'same-origin',
    headers,
    body: form ? body : body === undefined ? undefined : JSON.stringify(body),
  })
}

export async function api<T>(path: ApiPath, options?: Options): Promise<T> {
  return readEnvelope<T>(await workspaceRequest(path, options))
}

export async function postNDJSON(path: ApiPath, body: object, signal: AbortSignal, onEvent: (value: unknown) => void, headers?: HeadersInit) {
  const response = await workspaceRequest(path, { method: 'POST', body, signal, headers })
  if (!response.ok || !response.headers.get('Content-Type')?.startsWith('application/x-ndjson')) {
    await readEnvelope(response)
    throw new ApiError('AI 返回了无法读取的响应。', 502)
  }
  const reader = response.body?.getReader()
  if (!reader) throw new ApiError('AI 连接已中断，请重试。', 502)
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let pending = ''
  function accept(line: string) {
    if (line.length > 256 * 1024) throw new ApiError('AI 返回的内容过长。', 502)
    if (line.trim()) onEvent(JSON.parse(line) as unknown)
  }
  try {
    for (;;) {
      const { value, done } = await reader.read()
      signal.throwIfAborted()
      if (done) {
        accept(pending + decoder.decode())
        break
      }
      const lines = (pending + decoder.decode(value, { stream: true })).split('\n')
      pending = lines.pop() ?? ''
      for (const line of lines) accept(line)
      if (pending.length > 256 * 1024) throw new ApiError('AI 返回的内容过长。', 502)
    }
  } catch (cause) {
    if (cause instanceof ApiError || signal.aborted) throw cause
    throw new ApiError('AI 连接已中断，请重试。', 502)
  } finally {
    void reader.cancel().catch(() => undefined)
    reader.releaseLock()
  }
}

export async function imageApi(path: ApiPath, signal?: AbortSignal): Promise<Blob> {
  const response = await fetch(`/api/v1${path}`, { credentials: 'same-origin', signal })
  if (response.ok && response.headers.get('Content-Type')?.startsWith('image/')) return response.blob()
  await readEnvelope(response)
  throw new ApiError('暂时无法读取二维码。', response.status)
}

export async function getSiteBrand(signal: AbortSignal) {
  const response = await fetch('/api/public/v1/site', { credentials: 'omit', cache: 'no-store', signal })
  return readEnvelope<{ platform_name: string; icon_url: string | null }>(response, false)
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
