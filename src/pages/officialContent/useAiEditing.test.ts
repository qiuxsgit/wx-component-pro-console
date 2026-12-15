import { Editor, type JSONContent } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import type { AIEvent, AIRequest } from '../../lib/officialAi'
import { aiTarget } from './aiEditor'
import { BlockAppearance } from './articleTypography'
import { useAiEditing } from './useAiEditing'

afterEach(() => vi.unstubAllGlobals())

async function runEditing(request: AIRequest, events: AIEvent[], content: JSONContent = { type: 'doc', content: [{ type: 'paragraph' }] }) {
  const editor = new Editor({ element: null, extensions: [StarterKit, BlockAppearance], content })
  // The headless editor has usable transactions but no mounted view.
  vi.spyOn(editor, 'isDestroyed', 'get').mockReturnValue(false)
  const requestAnimationFrame = vi.fn(() => 1)
  vi.stubGlobal('window', { cancelAnimationFrame: vi.fn(), requestAnimationFrame })
  vi.stubGlobal('fetch', async () => new Response(
    events.map(event => `data: ${JSON.stringify(event)}\n\n`).join(''),
    { headers: { 'Content-Type': 'text/event-stream' } },
  ))
  let editing!: ReturnType<typeof useAiEditing>
  function Harness() {
    editing = useAiEditing({ path: '/test', editor, locked: false, platform: true, onCreditActivity: () => {} })
    return null
  }
  try {
    renderToString(createElement(Harness))
    const question = vi.fn()
    const completed = await editing.start(request, aiTarget(editor.state), request.guided ? {
      images: [], onQuestion: question, onCover: vi.fn(), makeCover: false,
    } : undefined)
    return { completed, question, doc: editor.state.doc, thinkingFrames: requestAnimationFrame.mock.calls.length }
  } finally {
    editor.destroy()
  }
}

const layoutEvent = { type: 'layout', changes: [{ block: 1, style: 'heading', level: 2 }] } as const satisfies AIEvent
const composeEvents = [
  { type: 'stage', stage: 'write' },
  { type: 'delta', text: '先记一笔账。\n\n查看明细\n\n打开明细核对记录。' },
  { type: 'stage', stage: 'format' },
  layoutEvent,
] satisfies AIEvent[]

it('writes the completed article layout into the editor', async () => {
  const { completed, doc } = await runEditing({ operation: 'compose' }, [
    ...composeEvents, { type: 'done' },
  ])
  expect(completed).toBe(true)
  expect(doc.child(1).type.name).toBe('heading')
  expect(doc.child(1).attrs).toMatchObject({ level: 2, fontSize: '20px', lineHeight: '1.5' })
  expect(doc.child(1).textContent).toBe('查看明细')
})

it('keeps the writing editable if the stream ends before confirming completion', async () => {
  const { completed, doc } = await runEditing({ operation: 'compose' }, composeEvents)
  expect(completed).toBe(false)
  expect(doc.child(1).type.name).toBe('paragraph')
  expect(doc.child(1).textContent).toBe('查看明细')
})

it('keeps the text already written when the balance runs out', async () => {
  const { completed, doc } = await runEditing({ operation: 'compose' }, [
    { type: 'stage', stage: 'write' }, { type: 'delta', text: '先记一笔账。' },
    { type: 'credit_result', credit: { enabled: true, status: 'settled', points: '2' } },
    { type: 'error', stage: 'write', code: 'credits_insufficient', message: '工作空间 AI 点数不足，已停止生成。' },
  ])
  expect(completed).toBe(false)
  expect(doc.textContent).toBe('先记一笔账。')
})

it('accepts new thinking while composing after writing has finished', async () => {
  const { completed, thinkingFrames } = await runEditing({ operation: 'compose' }, [
    { type: 'stage', stage: 'write' }, { type: 'reasoning', text: '先理清主题' },
    { type: 'delta', text: '先记一笔账。\n\n查看明细' },
    { type: 'stage', stage: 'format' }, { type: 'reasoning', text: '接下来选择标题层级' },
    layoutEvent, { type: 'done' },
  ])
  expect(completed).toBe(true)
  expect(thinkingFrames).toBe(2)
})

it('keeps standalone formatting out of the document before the user applies it', async () => {
  const { completed, doc } = await runEditing({ operation: 'format' }, [
    { type: 'stage', stage: 'format' }, layoutEvent, { type: 'done' },
  ], { type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: '先记一笔账。' }] },
    { type: 'paragraph', content: [{ type: 'text', text: '查看明细' }] },
  ] })
  expect(completed).toBe(true)
  expect(doc.child(1).type.name).toBe('paragraph')
})

it('waits for the question run to settle without writing the question to the article', async () => {
  const { completed, doc, question } = await runEditing({ operation: 'compose', guided: 'ask' }, [
    { type: 'stage', stage: 'write' }, { type: 'question', text: '能举个例子吗？' }, { type: 'done' },
  ])
  expect(completed).toBe(true)
  expect(doc.textContent).toBe('')
  expect(question).toHaveBeenCalledWith('能举个例子吗？')
})
