import { ApiError, postEventStream, type ApiPath } from './api'

export type AIStage = 'write' | 'continue' | 'format' | 'review'
export type AIOperation = AIStage | 'draft' | 'compose'
export type AIBlock = { id: number; kind: string; text: string }

export interface AIRequest {
  operation: AIOperation
  platform?: boolean
  guided?: 'ask' | 'write'
  image_previews?: string[]
  title?: string
  direction?: string
  instruction?: string
  selection?: string
  context_heading?: string
  blocks?: AIBlock[]
}

const styles = ['paragraph', 'heading', 'bullet_list', 'ordered_list', 'blockquote'] as const
const issueKinds = ['typo', 'expression', 'consistency', 'verify'] as const
const creditStatuses = ['estimating', 'estimated', 'settled', 'pending_review', 'disabled', 'failed'] as const
const stages: readonly AIStage[] = ['write', 'continue', 'format', 'review']

export interface AIChange { block: number; style?: typeof styles[number]; level?: number; bold?: boolean }
export interface AIIssue {
  field: 'title' | 'body'; block?: number; kind: typeof issueKinds[number]
  quote: string; reason: string; replacement?: string
}

export interface AICompose { image_positions?: number[]; title: string; digest: string; image_hint: string; image_request?: { prompt: string; after_paragraph: number } }
export interface AIImageJob { stage: 'image'; image_job_id: string; article_id: string; purpose: 'body'; status: 'running'; position: number }
export interface AIImageJobError { stage: 'image'; code: string; message: string }
export interface AICreditProgress { enabled: boolean; points: string | null; status: typeof creditStatuses[number] }

export type AIEvent =
  | { type: 'stage'; stage: AIStage }
  | { type: 'delta' | 'reasoning'; text: string }
  | { type: 'question'; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'layout'; changes: AIChange[] }
  | ({ type: 'compose' } & AICompose)
  | ({ type: 'image_job' } & AIImageJob)
  | ({ type: 'image_job_error' } & AIImageJobError)
  | { type: 'review'; issues: AIIssue[] }
  | { type: 'credit_estimate' | 'credit_result'; credit: AICreditProgress }
  | { type: 'error'; stage: AIStage; code: string; message: string }
  | { type: 'done' }

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function blockID(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function change(value: unknown): value is AIChange {
  return record(value) && blockID(value.block) &&
    (value.style === undefined || styles.some(style => style === value.style)) &&
    (value.level === undefined || blockID(value.level)) &&
    (value.bold === undefined || typeof value.bold === 'boolean')
}

function issue(value: unknown): value is AIIssue {
  return record(value) && (value.field === 'body' ? blockID(value.block) : value.field === 'title') &&
    issueKinds.some(kind => kind === value.kind) && typeof value.quote === 'string' && !!value.quote.trim() &&
    typeof value.reason === 'string' && (value.replacement === undefined || typeof value.replacement === 'string')
}

function isStage(value: unknown): value is AIStage { return stages.some(stage => stage === value) }

function creditProgress(value: unknown): value is AICreditProgress {
  return record(value) && typeof value.enabled === 'boolean' && creditStatuses.some(status => status === value.status) &&
    (value.points === null || typeof value.points === 'string' && /^\d+$/.test(value.points))
}

function parseEvent(value: unknown): AIEvent | undefined {
  if (record(value)) {
    if (value.type === 'heartbeat') return
    if (value.type === 'done') return { type: 'done' }
    if (value.type === 'stage' && isStage(value.stage)) return { type: 'stage', stage: value.stage }
    if ((value.type === 'delta' || value.type === 'reasoning') && typeof value.text === 'string' && value.text) return { type: value.type, text: value.text }
    if (value.type === 'question' && typeof value.text === 'string' && value.text.trim()) return { type: 'question', text: value.text }
    if (value.type === 'paragraph' && typeof value.text === 'string' && value.text.trim() && !/[\r\n]/.test(value.text)) return { type: 'paragraph', text: value.text }
    if (value.type === 'layout' && Array.isArray(value.changes) && value.changes.every(change)) return { type: 'layout', changes: value.changes }
    if (value.type === 'compose' && typeof value.title === 'string' && typeof value.digest === 'string' && typeof value.image_hint === 'string') {
      const image_request = record(value.image_request) && typeof value.image_request.prompt === 'string' && value.image_request.prompt.trim() && typeof value.image_request.after_paragraph === 'number' && Number.isSafeInteger(value.image_request.after_paragraph) && value.image_request.after_paragraph >= 1 ? { prompt: value.image_request.prompt, after_paragraph: value.image_request.after_paragraph } : undefined
      const image_positions = Array.isArray(value.image_positions) && value.image_positions.every(blockID) ? value.image_positions : undefined
      return { type: 'compose', ...(image_positions ? { image_positions } : {}), title: value.title, digest: value.digest, image_hint: value.image_hint, ...(image_request ? { image_request } : {}) }
    }
    if (value.type === 'image_job' && typeof value.image_job_id === 'string' && typeof value.article_id === 'string' && value.purpose === 'body' && value.status === 'running' && typeof value.position === 'number' && Number.isSafeInteger(value.position) && value.position >= 0) {
      return { type: 'image_job', stage: 'image', image_job_id: value.image_job_id, article_id: value.article_id, purpose: 'body', status: 'running', position: value.position }
    }
    if (value.type === 'image_job_error' && value.stage === 'image' && typeof value.code === 'string' && typeof value.message === 'string') {
      return { type: 'image_job_error', stage: 'image', code: value.code, message: value.message }
    }
    if (value.type === 'review' && Array.isArray(value.issues) && value.issues.every(issue)) return { type: 'review', issues: value.issues }
    if ((value.type === 'credit_estimate' || value.type === 'credit_result') && creditProgress(value.credit)) return { type: value.type, credit: value.credit }
    if (value.type === 'error' && isStage(value.stage) && typeof value.code === 'string' && typeof value.message === 'string') {
      return { type: 'error', stage: value.stage, code: value.code, message: value.message }
    }
  }
  throw new ApiError('AI 返回的内容格式无效，请重试。', 502)
}

export async function runOfficialAI(path: ApiPath, request: AIRequest, signal: AbortSignal, onEvent: (event: AIEvent) => void) {
  let done = false
  await postEventStream(`${path}/ai`, request, signal, value => {
    if (done) throw new ApiError('AI 返回的内容格式无效，请重试。', 502)
    const event = parseEvent(value)
    if (!event) return
    if (event.type === 'done') done = true
    onEvent(event)
    if (event.type === 'error') throw new ApiError(event.message, event.code === 'timeout' ? 408 : 502)
  }, { Accept: 'text/event-stream', 'X-AI-Reasoning': '1', 'X-AI-Credits': '1', 'X-AI-Run-ID': crypto.randomUUID() })
  if (!done) throw new ApiError('AI 连接已中断，请重试。', 502)
}
