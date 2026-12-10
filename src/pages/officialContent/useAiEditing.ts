import { useCallback, useEffect, useRef, useState } from 'react'
import { type Editor } from '@tiptap/react'
import { type Node } from '@tiptap/pm/model'
import { TextSelection, type Transaction } from '@tiptap/pm/state'
import { ApiError, errorText, type ApiPath } from '../../lib/api'
import { runOfficialAI, type AIIssue, type AIRequest, type AIStage } from '../../lib/officialAi'
import type { CreditActivity } from '../../lib/workspaceCredits'
import { aiEdit, aiTransaction, appendAIParagraph, documentBlocks, insertCandidate, insertContinuation, retryAiTarget, stopAIHistory, type AiTarget, type BlockRange } from './aiEditor'
import { previewLayout } from './aiLayout'
import { bodyRanges, checkedIssueRange, movedIssueRange, resolveIssue } from './aiReview'

type Status = 'running' | 'done' | 'stopped' | 'error' | 'stale'
type ReviewItem = { id: number; issue: AIIssue; range?: BlockRange; handled?: 'applied' | 'ignored' | 'verified' }

export interface AiEditingState {
  status: Status
  request: AIRequest
  stage: AIStage
  target: AiTarget
  message?: string
  paragraphs?: string[]
  layout?: { original: Node; draft: Node }
  review?: ReviewItem[]
}

type Run = { controller: AbortController; editor: Editor; expected: Node }

export function useAiEditing({ path, editor, locked, onCreditActivity }: {
  path: ApiPath; editor: Editor | null; locked: boolean; onCreditActivity: (activity: CreditActivity) => void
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
    setState(previous => previous?.status === 'running' ? { ...previous, status: 'stopped', paragraphs: undefined, message: '已停止' } : previous)
  }

  function reset() {
    abort()
    setState(undefined)
  }

  const invalidate = useCallback(() => {
    abort()
    setState(previous => previous && (previous.status === 'running' || previous.layout || previous.paragraphs || previous.review)
      ? { ...previous, status: 'stale', layout: undefined, paragraphs: undefined, message: '文章已修改，请重新运行 AI 编辑。' } : undefined)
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

  async function start(request: AIRequest, target: AiTarget) {
    if (!editor || locked || !editor.isEditable || active.current || target.doc !== editor.state.doc) return false
    const run: Run = { controller: new AbortController(), editor, expected: target.doc }
    active.current = run
    const writeDirectly = request.operation === 'draft' || request.operation === 'write' && editor.isEmpty
    const started = Date.now()
    const lines: string[] = []
    let ranges = bodyRanges(run.expected)
    let stage: AIStage = request.operation === 'draft' ? 'write' : request.operation
    let startedNotified = false
    let settled = false
    setState({ status: 'running', request, stage, target })
    const current = () => active.current === run && !editor.isDestroyed && editor.isEditable && editor.state.doc === run.expected
    const dispatch = (tr: Transaction) => {
      editor.view.dispatch(tr)
      run.expected = editor.state.doc
    }
    try {
      await runOfficialAI(path, request, run.controller.signal, event => {
        if (!current()) {
          run.controller.abort()
          return
        }
        if (event.type === 'stage') {
          if (!startedNotified) {
            startedNotified = true
            onCreditActivity('started')
          }
          stage = event.stage
          if (stage !== 'write') {
            const boundary = stopAIHistory(editor.state)
            if (boundary) dispatch(boundary)
          }
          setState(previous => previous && { ...previous, stage })
        } else if (event.type === 'paragraph') {
          if (writeDirectly) dispatch(appendAIParagraph(editor.state, event.text, lines.length, started))
          lines.push(event.text)
          if (!writeDirectly && request.operation === 'write') setState(previous => previous && { ...previous, paragraphs: [...lines] })
        } else if (event.type === 'layout') {
          const doc = editor.state.doc
          if (request.operation === 'draft') {
            const blocks = documentBlocks(doc)
            if (blocks.length !== lines.length || blocks.some((block, index) => block.text !== lines[index])) {
              throw new ApiError('正文已变化，请重新排版。', 409)
            }
          }
          const allowed = request.operation === 'draft' ? lines.map((_, i) => i) : target.blocks.map(block => block.id)
          const formatted = previewLayout(doc, event.changes, new Set(allowed))
          if (!formatted) throw new ApiError('AI 返回了无法应用的排版，请重试。', 502)
          ranges = formatted.blockRanges
          if (request.operation === 'draft' && !doc.eq(formatted.doc)) dispatch(aiEdit(editor.state.tr.replaceWith(0, doc.content.size, formatted.doc.content)))
          else if (request.operation === 'format') setState(previous => previous && { ...previous,
            layout: doc.eq(formatted.doc) ? undefined : { original: doc, draft: formatted.doc }, message: doc.eq(formatted.doc) ? '排版无需调整' : undefined })
        } else if (event.type === 'review') {
          const items = event.issues.map((issue, id) => ({ issue, id, range: resolveIssue(editor.state.doc, issue, ranges) })).sort((left, right) =>
            (left.issue.block ?? -1) - (right.issue.block ?? -1) ||
            (left.range?.from ?? 0) - (right.range?.from ?? 0))
          setState(previous => previous && { ...previous, message: items.length ? undefined : '未发现需要修改的问题', review: items })
        } else if (event.type === 'error') {
          settled = true
          stage = event.stage
        } else if (event.type === 'done') settled = true
      })
      if (!current()) return false
      if (request.operation === 'continue') {
        if (lines.length !== 1) throw new ApiError('未生成可用的续写段落，请重试。', 502)
        dispatch(insertContinuation(editor.state, target, lines[0]))
        editor.view.focus()
      }
      const message = request.operation === 'continue' ? '已续写一段，可撤销。' : writeDirectly && !lines.length ? '未生成内容' : undefined
      setState(previous => previous && { ...previous, status: 'done', message: message ?? previous.message })
      return true
    } catch (cause) {
      if (current()) setState(previous => previous && { ...previous, stage, status: 'error', paragraphs: undefined, message: errorText(cause) })
      return false
    } finally {
      if (active.current === run) abort()
      onCreditActivity(settled ? 'finished' : 'aborted')
    }
  }

  const retryTarget = state && editor && retryAiTarget(editor.state, state.target, state.request.operation)

  function retry(title: string) {
    if (!state || !editor) return
    const operation = state.request.operation === 'draft' ? state.stage : state.request.operation
    if (operation === 'continue') return
    const target = retryAiTarget(editor.state, state.target, state.request.operation)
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
    void start(request, target)
  }

  function applyCandidate(action: 'replace' | 'insert' | 'below') {
    if (!editor || locked || !editor.isEditable || state?.status !== 'done' || !state.paragraphs?.length || editor.state.doc !== state.target.doc) return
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

  return { state, start, stop, reset, retry, retryAvailable: !!retryTarget, invalidate, applyLayout, applyCandidate, locate, handleIssue }
}

export type AiEditing = ReturnType<typeof useAiEditing>
