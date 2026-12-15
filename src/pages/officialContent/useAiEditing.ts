import { useCallback, useEffect, useRef, useState } from 'react'
import { type Editor } from '@tiptap/react'
import { type Node } from '@tiptap/pm/model'
import { TextSelection, type Transaction } from '@tiptap/pm/state'
import { ApiError, errorText, type ApiPath } from '../../lib/api'
import { runOfficialAI, type AICompose, type AICreditProgress, type AIIssue, type AIRequest, type AIStage } from '../../lib/officialAi'
import type { CreditActivity } from '../../lib/workspaceCredits'
import { aiEdit, aiTextChunks, aiTransaction, appendAIParagraph, appendAIText, documentBlocks, insertCandidate, retryAiTarget, stopAIHistory, type AiTarget, type BlockRange } from './aiEditor'
import { previewLayout } from './aiLayout'
import { bodyRanges, checkedIssueRange, movedIssueRange, resolveIssue } from './aiReview'
import { illustrate, type SourceImage } from './guidedCompose'
import { generalArticleLayout } from './articleTypography'
import { appendThinkingLine, emptyThinkingLine, type ThinkingLine } from './thinkingLine'

type Status = 'running' | 'done' | 'stopped' | 'error' | 'stale'
type ReviewItem = { id: number; issue: AIIssue; range?: BlockRange; handled?: 'applied' | 'ignored' | 'verified' }

export interface AiEditingState {
  status: Status
  request: AIRequest
  stage: AIStage
  target: AiTarget
  thinking?: ThinkingLine
  credit?: AICreditProgress
  outputPosition?: number
  message?: string
  illustrating?: boolean
  warning?: string
  paragraphs?: string[]
  compose?: AICompose
  layout?: { original: Node; draft: Node }
  review?: ReviewItem[]
}

type Run = { controller: AbortController; editor: Editor; expected: Node }

export function useAiEditing({ path, editor, locked, platform, onCreditActivity, onCompose, onImageRequest }: {
  path: ApiPath; editor: Editor | null; locked: boolean; platform: boolean; onCreditActivity: (activity: CreditActivity) => void; onCompose?: (result: AICompose) => void; onImageRequest?: (request: { prompt: string; after_paragraph: number }) => void
}) {
  const [state, setState] = useState<AiEditingState>()
  const active = useRef<Run | undefined>(undefined)

  const abort = useCallback(() => {
    const run = active.current
    active.current = undefined
    if (run) {
      run.controller.abort()
      if (!run.editor.isDestroyed) {
        const boundary = stopAIHistory(run.editor.state)
        if (boundary) run.editor.view.dispatch(boundary)
      }
    }
  }, [])

  function stop() {
    abort()
    setState(previous => previous?.status === 'running' ? { ...previous, status: 'stopped', thinking: undefined, paragraphs: undefined, message: '已停止' } : previous)
  }

  function reset() {
    abort()
    setState(undefined)
  }

  const invalidate = useCallback(() => {
    abort()
    setState(previous => previous && (previous.status === 'running' || previous.layout || previous.paragraphs || previous.review)
      ? { ...previous, status: 'stale', thinking: undefined, layout: undefined, paragraphs: undefined, message: '文章已修改，请重新运行 AI 编辑。' } : undefined)
  }, [abort])

  useEffect(() => {
    if (!editor) return
    function onTransaction({ transaction }: { transaction: Transaction }) {
      if (transaction.docChanged && !transaction.getMeta(aiTransaction)) invalidate()
    }
    editor.on('transaction', onTransaction)
    return () => {
      editor.off('transaction', onTransaction)
      if (active.current?.editor === editor) abort()
    }
  }, [editor, abort, invalidate])

  async function start(request: AIRequest, target: AiTarget, guided?: {
    images: SourceImage[]; makeCover: boolean; onQuestion: (text: string) => void; onCover: (file: File) => void
  }) {
    if (!editor || locked || !editor.isEditable || active.current || target.doc !== editor.state.doc) return false
    const run: Run = { controller: new AbortController(), editor, expected: target.doc }
    active.current = run
    const continuing = request.operation === 'continue'
    const rewrite = request.operation === 'write' && !!request.selection
    const readText = aiTextChunks(continuing)
    const started = Date.now()
    const lines: string[] = []
    let cursor: number | undefined
    let ranges = bodyRanges(run.expected)
    let stage: AIStage = request.operation === 'draft' || request.operation === 'compose' ? 'write' : request.operation
    let startedNotified = false
    let settled = false
    let balanceLimited = false
    let composedLayout: Node | undefined
    let question = ''
    let metadata: AICompose | undefined
    let thinking = request.operation === 'draft' ? undefined : emptyThinkingLine
    let thinkingFrame = 0
    setState({ status: 'running', request, stage, target, thinking })
    const current = () => active.current === run && !editor.isDestroyed && editor.isEditable && editor.state.doc === run.expected
    const dispatch = (tr: Transaction) => {
      editor.view.dispatch(tr)
      run.expected = editor.state.doc
    }
    const endThinking = () => {
      if (!thinking) return
      thinking = undefined
      window.cancelAnimationFrame(thinkingFrame)
      thinkingFrame = 0
      setState(previous => previous && { ...previous, thinking: undefined })
    }
    const receiveText = (chunks: ReturnType<typeof readText>) => {
      if (!chunks.length) return
      endThinking()
      if (rewrite) {
        for (const chunk of chunks) {
          if (!lines.length || chunk.newParagraph) lines.push(chunk.text)
          else lines[lines.length - 1] += chunk.text
        }
        setState(previous => previous && { ...previous, paragraphs: [...lines] })
      } else {
        const result = appendAIText(editor.state, target, chunks, cursor, started, continuing)
        const first = cursor === undefined
        dispatch(result.tr)
        cursor = result.cursor
        setState(previous => previous && { ...previous, outputPosition: result.cursor })
        if (continuing && first) editor.view.focus()
      }
    }
    try {
      await runOfficialAI(path, platform ? { ...request, platform: true } : request, run.controller.signal, event => {
        if (!current()) {
          run.controller.abort()
          return
        }
        if (event.type === 'stage') {
          if (!startedNotified) {
            startedNotified = true
            onCreditActivity('started')
          }
          if (request.operation === 'compose' && stage === 'write' && event.stage === 'format') {
            thinking = emptyThinkingLine
          }
          stage = event.stage
          if (stage !== 'write') {
            const boundary = stopAIHistory(editor.state)
            if (boundary) dispatch(boundary)
          }
          const stageThinking = thinking
          setState(previous => previous && { ...previous, stage: event.stage, thinking: stageThinking })
        } else if (event.type === 'reasoning') {
          if (!thinking) return
          thinking = appendThinkingLine(thinking, event.text)
          if (!thinkingFrame) thinkingFrame = window.requestAnimationFrame(() => {
            thinkingFrame = 0
            const line = thinking
            if (current() && line) setState(previous => previous && { ...previous, thinking: line })
          })
        } else if (event.type === 'delta') {
          receiveText(readText(event.text))
        } else if (event.type === 'paragraph') {
          if (request.operation === 'draft') {
            dispatch(appendAIParagraph(editor.state, event.text, lines.length, started))
            lines.push(event.text)
          } else {
            receiveText([{ text: event.text, newParagraph: cursor !== undefined || lines.length > 0 }])
          }
        } else if (event.type === 'question') {
          question = event.text
        } else if (event.type === 'compose') {
          if (request.operation === 'compose') {
            metadata = event
            onCompose?.(metadata)
            if (!guided && metadata.image_request) onImageRequest?.(metadata.image_request)
            setState(previous => previous && { ...previous, compose: metadata })
          }
        } else if (event.type === 'layout') {
          endThinking()
          const doc = editor.state.doc
          if (request.operation === 'draft') {
            const blocks = documentBlocks(doc)
            if (blocks.length !== lines.length || blocks.some((block, index) => block.text !== lines[index])) {
              throw new ApiError('正文已变化，请重新排版。', 409)
            }
          }
          const allowed = request.operation === 'draft' ? lines.map((_, i) => i) :
            request.operation === 'compose' ? documentBlocks(doc).map(block => block.id) : target.blocks.map(block => block.id)
          const formatted = previewLayout(doc, event.changes, new Set(allowed))
          if (!formatted) throw new ApiError('AI 返回了无法应用的排版，请重试。', 502)
          ranges = formatted.blockRanges
          if (request.operation === 'draft' && !doc.eq(formatted.doc)) dispatch(aiEdit(editor.state.tr.replaceWith(0, doc.content.size, formatted.doc.content)))
          else if (request.operation === 'compose') composedLayout = generalArticleLayout(formatted.doc)
          else if (request.operation === 'format') {
            const unchanged = doc.eq(formatted.doc)
            setState(previous => previous && { ...previous,
              layout: unchanged ? undefined : { original: doc, draft: formatted.doc }, message: unchanged ? '排版无需调整' : undefined })
          }
        } else if (event.type === 'review') {
          endThinking()
          const items = event.issues.map((issue, id) => ({ issue, id, range: resolveIssue(editor.state.doc, issue, ranges) })).sort((left, right) =>
            (left.issue.block ?? -1) - (right.issue.block ?? -1) ||
            (left.range?.from ?? 0) - (right.range?.from ?? 0))
          setState(previous => previous && { ...previous, message: items.length ? undefined : '未发现需要修改的问题', review: items })
        } else if (event.type === 'credit_estimate') {
          setState(previous => previous && { ...previous, credit: event.credit })
        } else if (event.type === 'error') {
          settled = true
          stage = event.stage
          balanceLimited = event.code === 'credits_insufficient'
        } else if (event.type === 'done') settled = true
      })
      if (!current()) return false
      let message = continuing ? '已续写一段，可撤销。' : undefined
      if (composedLayout && !editor.state.doc.eq(composedLayout)) {
        dispatch(aiEdit(editor.state.tr.replaceWith(0, editor.state.doc.content.size, composedLayout.content)))
        message = '成稿已排版，可撤销。'
      }
      let warning: string | undefined
      if (guided && question) guided.onQuestion(question)
      else if (guided && metadata) {
        setState(previous => previous && { ...previous, illustrating: true, thinking: undefined })
        const title = guided.makeCover ? request.title?.trim() || metadata.title : ''
        const art = await illustrate(editor.state.doc, path, guided.images, metadata, title, run.controller.signal)
        if (!current()) return false
        if (!editor.state.doc.eq(art.doc)) dispatch(aiEdit(editor.state.tr.replaceWith(0, editor.state.doc.content.size, art.doc.content)))
        if (art.cover) guided.onCover(art.cover)
        warning = art.warning
        message = warning ? '正文已保留，请检查图片。' : '图文已生成，请预览并保存草稿。'
      }
      setState(previous => previous && { ...previous, status: 'done', illustrating: false, warning, thinking: undefined, message: message ?? previous.message })
      return true
    } catch (cause) {
      if (current()) setState(previous => previous && { ...previous, stage, status: 'error', thinking: undefined,
        paragraphs: balanceLimited ? previous.paragraphs : undefined, message: errorText(cause) })
      return false
    } finally {
      window.cancelAnimationFrame(thinkingFrame)
      if (active.current === run) abort()
      onCreditActivity(settled ? 'finished' : 'aborted')
    }
  }

  const retryTarget = state && editor && (state.request.operation === 'compose' && state.stage === 'write' && !editor.isEmpty ||
    (state.request.operation === 'continue' || state.request.operation === 'write' && !state.request.selection) && state.target.doc !== editor.state.doc
    ? undefined : retryAiTarget(editor.state, state.target, state.request.operation))

  function retry(title: string) {
    if (!state || !editor) return
    const operation = state.request.operation === 'draft' || state.request.operation === 'compose' && state.stage !== 'write' ?
      state.stage : state.request.operation
    const target = retryTarget
    if (!target) return
    const blocks = editor.isEmpty ? [] : target.blocks
    const request: AIRequest = { operation, blocks }
    if (operation !== 'format') {
      request.title = title
      request.direction = state.request.direction
      if (state.request.operation !== 'draft' || operation === 'write') request.instruction = state.request.instruction
    }
    if (operation === 'write' && target === state.target && state.request.selection) {
      request.selection = state.request.selection
      delete request.blocks
    }
    if (operation === 'continue') {
      request.context_heading = target.heading
      request.blocks = target.blocks
    }
    void start(request, target)
  }

  function applyCandidate(action: 'replace' | 'below') {
    if (!editor || locked || !editor.isEditable || state?.status === 'running' || !state?.paragraphs?.length || editor.state.doc !== state.target.doc) return
    editor.view.dispatch(insertCandidate(editor.state, state.target, state.paragraphs, action))
    editor.view.focus()
    setState({ ...state, paragraphs: undefined, message: '文案已写入正文，可撤销。' })
  }

  function applyLayout() {
    if (!editor || locked || !editor.isEditable || state?.status !== 'done' || !state.layout || editor.state.doc !== state.layout.original) return
    editor.view.dispatch(aiEdit(editor.state.tr.replaceWith(0, editor.state.doc.content.size, state.layout.draft.content)))
    setState({ ...state, layout: undefined, message: '排版已应用，可撤销。' })
  }

  function locate(item: ReviewItem) {
    if (!editor || !state?.review || state.status === 'stale' || locked) return
    const range = checkedIssueRange(editor.state.doc, item.issue, item.range)
    if (range) {
      editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, range.from, range.to)).scrollIntoView())
      editor.view.focus()
    }
  }

  function handleIssue(item: ReviewItem, status: NonNullable<ReviewItem['handled']>) {
    if (!editor || locked || !editor.isEditable || !state?.review || state.status === 'stale') return
    let review = state.review
    if (status === 'applied') {
      const range = checkedIssueRange(editor.state.doc, item.issue, item.range)
      if (!range || !item.issue.replacement || item.issue.kind === 'verify' || editor.state.doc.rangeHasMark(range.from, range.to, editor.schema.marks.link)) return
      const tr = aiEdit(editor.state.tr.insertText(item.issue.replacement, range.from, range.to))
      review = review.map(other => ({ ...other, range: movedIssueRange(other.range, range, tr.mapping) }))
      editor.view.dispatch(tr)
    }
    setState({ ...state, review: review.map(other => other.id === item.id ? { ...other, handled: status } : other) })
  }

  const rewriteTarget = state?.request.selection && (state.status === 'running' || state.paragraphs) ? state.target : undefined
  return { state, start, stop, reset, retry, retryAvailable: !!retryTarget && !(state?.request.guided && state.stage === 'write'), rewriteTarget, invalidate, applyLayout, applyCandidate, locate, handleIssue }
}

export type AiEditing = ReturnType<typeof useAiEditing>
