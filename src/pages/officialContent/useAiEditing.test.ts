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
  const onImages = vi.fn()
  let editing!: ReturnType<typeof useAiEditing>
  function Harness() {
    editing = useAiEditing({ path: '/test', editor, locked: false, platform: true, onCreditActivity: () => {}, onImages })
    return null
  }
  try {
    renderToString(createElement(Harness))
    const question = vi.fn()
    const completed = await editing.start(request, aiTarget(editor.state), request.guided ? {
      images: [], onQuestion: question, onCover: vi.fn(), makeCover: false,
    } : undefined)
    return { completed, question, onImages, doc: editor.state.doc, thinkingFrames: requestAnimationFrame.mock.calls.length }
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

it('suggests only a body image for an article with a cover after guided composition finishes', async () => {
  const events: AIEvent[] = [{ type: 'compose', title: '记账', digest: '核对记录', image_hint: '账簿', image_request: { prompt: '桌上的账本', after_paragraph: 1 } }, ...composeEvents]
  const request = { operation: 'compose', guided: 'ask' } as const
  const interrupted = await runEditing(request, events)
  expect(interrupted.onImages).not.toHaveBeenCalled()
  const { onImages, doc } = await runEditing(request, [...events, { type: 'done' }])
  expect(onImages).toHaveBeenCalledWith([expect.objectContaining({ purpose: 'body', prompt: expect.stringContaining('桌上的账本'), anchor: { index: 0, text: '先记一笔账。' } })])
  expect(doc.childCount).toBe(3)
})

it('writes the completed article layout into the editor', async () => {
  const { completed, doc } = await runEditing({ operation: 'compose' }, [
    ...composeEvents, { type: 'done' },
  ])
  expect(completed).toBe(true)
  expect(doc.child(1).type.name).toBe('heading')
  expect(doc.child(1).attrs).toMatchObject({ level: 2, fontSize: '20px', lineHeight: '1.5' })
  expect(doc.child(1).textContent).toBe('查看明细')
})

it('leaves the editor untouched if the compose stream ends before confirming completion', async () => {
  const { completed, doc } = await runEditing({ operation: 'compose' }, composeEvents)
  expect(completed).toBe(false)
  expect(doc.childCount).toBe(1)
  expect(doc.textContent).toBe('')
})

it('never inserts unfinished text into the article when the balance runs out', async () => {
  const { completed, doc } = await runEditing({ operation: 'compose' }, [
    { type: 'stage', stage: 'write' }, { type: 'delta', text: '先记一笔账。' },
    { type: 'credit_result', credit: { enabled: true, status: 'settled', points: '2' } },
    { type: 'error', stage: 'write', code: 'credits_insufficient', message: '工作空间 AI 点数不足，已停止生成。' },
  ])
  expect(completed).toBe(false)
  expect(doc.textContent).toBe('')
})

it('only inserts complete chat copy at the cursor, preserving surrounding content', async () => {
  const content = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '原文' }] }] }
  const events: AIEvent[] = [{ type: 'stage', stage: 'write' }, { type: 'delta', text: '第一段' }, { type: 'delta', text: '\n\n第二段' }]
  const interrupted = await runEditing({ operation: 'write' }, events, content)
  expect(interrupted.doc.textContent).toBe('原文')
  const { doc } = await runEditing({ operation: 'write' }, [...events, { type: 'done' }], content)
  expect(doc.textBetween(0, doc.content.size, '/')).toBe('第一段/第二段原文')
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
