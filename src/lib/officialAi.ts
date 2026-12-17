import type { Answer, Question } from '../QuestionCard'
import { api, ApiError, postEventStream, type ApiPath } from './api'
import { safeExternalURL, type CommentSetting } from './officialContent'

export type AIStage = 'write' | 'continue' | 'format' | 'review'
export type AIOperation = AIStage | 'draft' | 'compose'
export type AIBlock = { id: number; kind: string; text: string }

export interface AIRequest {
  operation: AIOperation
  platform?: boolean
  list_items?: number[]
  guided?: 'ask' | 'write'
  image_previews?: string[]
  title?: string
  direction?: string
  instruction?: string
  selection?: string
  context_heading?: string
  blocks?: AIBlock[]
}

const chatSkills = ['compose', 'write', 'rewrite', 'continue', 'review', 'format', 'image'] as const
export type ChatSkill = typeof chatSkills[number]
export interface ChatSettingsChange {
  type: 'settings'
  digest?: string
  content_source_url?: string
  comments?: CommentSetting
  cover_prompt?: string
}

export type ProjectRef = { project_id: string; node_id: string }
export type ProjectImage = ProjectRef & { version: number; after_paragraph: number }
export type Questions = { type: 'questions'; task_id: string; questions: Question[] }

export function cancelQuestions(path: ApiPath, task: string) {
  return api(`${path}/ai/questions/${encodeURIComponent(task)}`, { method: 'DELETE' })
}

export interface ChatRequest {
  assistant?: {
    conversation: string; article: string; revision: string; manual?: ChatSkill; vision?: boolean
    refs?: ProjectRef[]; task_id?: string; answers?: Answer[]
  }
  attachment_count?: number
  can_delete_text?: boolean
  image_previews?: string[]
  can_replace_image?: boolean
  settings?: { digest?: string; content_source_url?: string; comments: CommentSetting; has_cover: boolean }
  operation: 'chat'
  instruction: string
  platform?: boolean
  title?: string
  blocks?: AIBlock[]
  selection?: string
  cursor?: number
  skills: ChatSkill[]
  history: { user: string; reply: string }[]
}

export interface ChatImageEdit {
  type: 'image_edit'
  mode: 'swap' | 'before' | 'after'
  source: number
  target: number
}

export type ChatDeleteText = { type: 'delete_text'; block: number; quote: string }

export type ChatResult =
  | Questions
  | ChatDeleteText
  | ChatImageEdit
  | { type: 'image_edit'; mode: 'replace'; source: number }
  | ChatSettingsChange
  | { type: 'reply' | 'clarify'; text: string }
  | { type: 'action'; skill: ChatSkill; instruction: string; images?: ProjectImage[] }

const styles = ['paragraph', 'lead', 'heading', 'bullet_list', 'ordered_list', 'blockquote', 'callout'] as const
const issueKinds = ['typo', 'expression', 'consistency', 'verify'] as const
const creditStatuses = ['estimating', 'estimated', 'settled', 'pending_review', 'disabled', 'failed'] as const
const stages: readonly AIStage[] = ['write', 'continue', 'format', 'review']

const fonts = ['serif', 'sans-serif', 'monospace', 'KaiTi'] as const
const borders = ['left', 'box', 'bottom', 'top'] as const
const alignments = ['left', 'center', 'right', 'justify'] as const

export interface AITextStyle {
  bold?: boolean
  italic?: boolean
  underline?: boolean
  font_family?: typeof fonts[number]
  font_size?: number
  color?: string
  background?: string
}

export interface AIChange extends AITextStyle {
  block: number
  style?: typeof styles[number]
  level?: number
  align?: typeof alignments[number]
  border?: typeof borders[number]
  accent?: string
  border_color?: string
  highlights?: (AITextStyle & { quote: string })[]
}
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

function layoutColor(value: unknown) {
  return value === undefined || typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
}

function textStyle(value: Record<string, unknown>) {
  return ['bold', 'italic', 'underline'].every(key => value[key] === undefined || typeof value[key] === 'boolean') &&
    (value.font_family === undefined || fonts.some(font => font === value.font_family)) &&
    (value.font_size === undefined || blockID(value.font_size) && value.font_size >= 12 && value.font_size <= 24) &&
    layoutColor(value.color) && layoutColor(value.background)
}

function change(value: unknown): value is AIChange {
  return record(value) && blockID(value.block) &&
    (value.style === undefined || styles.some(style => style === value.style)) &&
    (value.level === undefined || blockID(value.level)) &&
    (value.align === undefined || alignments.some(align => align === value.align)) &&
    (value.border === undefined || borders.some(border => border === value.border)) &&
    layoutColor(value.accent) && layoutColor(value.border_color) && textStyle(value) &&
    (value.highlights === undefined || Array.isArray(value.highlights) && value.highlights.every(item =>
      record(item) && typeof item.quote === 'string' && item.quote.trim() && textStyle(item)))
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

function question(value: unknown): value is Question {
  return record(value) && typeof value.id === 'string' && typeof value.text === 'string' &&
    (value.kind === 'access' || value.kind === 'text' || (value.kind === 'single' || value.kind === 'multiple') &&
      Array.isArray(value.options) && value.options.every(option => record(option) && typeof option.id === 'string' &&
        typeof option.label === 'string' && (option.detail === undefined || typeof option.detail === 'string')))
}

function projectImage(value: unknown): value is ProjectImage {
  return record(value) && typeof value.project_id === 'string' && /^\d+$/.test(value.project_id) &&
    typeof value.node_id === 'string' && /^\d+$/.test(value.node_id) && blockID(value.version) &&
    blockID(value.after_paragraph) && value.after_paragraph > 0
}

type ChatEvent = ChatResult
  | { type: 'material'; text: string }
  | { type: 'stage'; stage: 'chat' }
  | { type: 'error'; stage: 'chat'; code: string; message: string }
  | { type: 'reasoning'; text: string }
  | Extract<AIEvent, { type: 'credit_estimate' | 'credit_result' | 'done' }>

function parseChatEvent(value: unknown): ChatEvent | undefined {
  if (record(value)) {
    if (value.type === 'material' && typeof value.text === 'string') return { type: 'material', text: value.text }
    if (value.type === 'questions' && typeof value.task_id === 'string' && value.task_id &&
        Array.isArray(value.questions) && value.questions.length && value.questions.every(question)) {
      return { type: 'questions', task_id: value.task_id, questions: value.questions }
    }
    if (value.type === 'stage' && value.stage === 'chat') return { type: 'stage', stage: 'chat' }
    if (value.type === 'error' && value.stage === 'chat' && typeof value.code === 'string' && typeof value.message === 'string') {
      return { type: 'error', stage: 'chat', code: value.code, message: value.message }
    }
    if ((value.type === 'reply' || value.type === 'clarify') && typeof value.text === 'string' && value.text.trim()) {
      return { type: value.type, text: value.text }
    }
    if (value.type === 'delete_text' && blockID(value.block) && typeof value.quote === 'string' && value.quote.trim()) {
      return { type: 'delete_text', block: value.block, quote: value.quote }
    }
    if (value.type === 'image_edit') {
      const { mode, source, target } = value
      if (mode === 'replace' && blockID(source) && target === undefined) return { type: 'image_edit', mode, source }
      if ((mode === 'swap' || mode === 'before' || mode === 'after') && blockID(source) && blockID(target) && source !== target) {
        return { type: 'image_edit', mode, source, target }
      }
    }
    if (value.type === 'settings') {
      const { digest, content_source_url, comments, cover_prompt } = value
      if ((digest !== undefined || content_source_url !== undefined || comments !== undefined || cover_prompt !== undefined) &&
        (digest === undefined || typeof digest === 'string' && [...digest].length <= 128 && digest === digest.trim()) &&
        (content_source_url === undefined || content_source_url === '' || typeof content_source_url === 'string' &&
          new TextEncoder().encode(content_source_url).length <= 1024 && safeExternalURL(content_source_url)) &&
        (comments === undefined || comments === 'all' || comments === 'fans' || comments === 'off') &&
        (cover_prompt === undefined || typeof cover_prompt === 'string' && cover_prompt.trim() && new TextEncoder().encode(cover_prompt).length <= 2400)) {
        return { type: 'settings', digest, content_source_url, comments, cover_prompt }
      }
    }
    if (value.type === 'action' && typeof value.instruction === 'string' && value.instruction.trim()) {
      const skill = chatSkills.find(name => name === value.skill)
      const images = value.images
      if (skill && (images === undefined || Array.isArray(images) && images.length <= 4 && images.every(projectImage))) {
        return { type: 'action', skill, instruction: value.instruction, images }
      }
    }
  }
  const event = parseEvent(value)
  if (!event || event.type === 'credit_estimate' || event.type === 'credit_result' || event.type === 'done') return event
  if (event.type === 'reasoning') return { type: 'reasoning', text: event.text }
  throw new ApiError('AI 返回的内容格式无效，请重试。', 502)
}

export function runOfficialAI(path: ApiPath, request: AIRequest, signal: AbortSignal, onEvent: (event: AIEvent) => void) {
  return runStream(path, request, signal, onEvent, parseEvent)
}

export function runOfficialChat(path: ApiPath, request: ChatRequest, signal: AbortSignal, onEvent: (event: ChatEvent) => void) {
  return runStream(path, request, signal, onEvent, parseChatEvent)
}

async function runStream<T extends AIEvent | ChatEvent>(path: ApiPath, request: AIRequest | ChatRequest,
  signal: AbortSignal, onEvent: (event: T) => void, parse: (value: unknown) => T | undefined) {
  let done = false
  await postEventStream(`${path}/ai`, request, signal, value => {
    if (done) throw new ApiError('AI 返回的内容格式无效，请重试。', 502)
    const event = parse(value)
    if (!event) return
    if (event.type === 'done') done = true
    onEvent(event)
    if (event.type === 'error') throw new ApiError(event.message, event.code === 'timeout' ? 408 : 502)
  }, { Accept: 'text/event-stream', 'X-AI-Reasoning': '1', 'X-AI-Credits': '1', 'X-AI-Run-ID': crypto.randomUUID() })
  if (!done) throw new ApiError('AI 连接已中断，请重试。', 502)
}
