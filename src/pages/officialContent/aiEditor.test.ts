import { history, undo } from '@tiptap/pm/history'
import { Schema } from '@tiptap/pm/model'
import { EditorState, TextSelection, type Transaction } from '@tiptap/pm/state'
import { Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { expect, it } from 'vitest'
import { aiHistoryPlugin, aiRewriteHighlightPlugin, aiTarget, aiTextChunks, appendAIParagraph, appendAIText, continuationTarget, highlightAiRewrite, insertCandidate, insertContinuation, retryAiTarget, rewriteTarget, selectedAiText, type AiTarget } from './aiEditor'

export const testSchema = new Schema({ nodes: {
  doc: { content: 'block+' }, paragraph: { group: 'block', content: 'inline*' },
  heading: { group: 'block', content: 'inline*', attrs: { level: { default: 2 } } },
  bulletList: { group: 'block', content: 'listItem+' }, orderedList: { group: 'block', content: 'listItem+' },
  listItem: { content: 'paragraph block*' }, blockquote: { group: 'block', content: 'block+' },
  image: { group: 'block', attrs: { src: {} } }, text: { group: 'inline' }, hardBreak: { group: 'inline', inline: true },
}, marks: { bold: {}, link: { attrs: { href: {} } } } })

const paragraph = (s: string) => testSchema.node('paragraph', null, s ? testSchema.text(s) : undefined)

it('streams text into an existing draft from its original cursor and undoes split paragraphs together', () => {
  const doc = testSchema.node('doc', null, [paragraph('前文后文')])
  let state = EditorState.create({ doc, selection: TextSelection.create(doc, 3), plugins: [history(), aiHistoryPlugin()] })
  const target = aiTarget(state)
  const read = aiTextChunks(false)
  const dispatch = (tr: Transaction) => { state = state.apply(tr) }
  const started = Date.now()
  let cursor: number | undefined
  function receive(delta: string) {
    const chunks = read(delta)
    if (!chunks.length) return
    const result = appendAIText(state, target, chunks, cursor, started, false)
    dispatch(result.tr)
    cursor = result.cursor
  }
  receive('第')
  expect(state.doc.textContent).toBe('前文第后文')
  receive('一句\n')
  receive('\n第二句')
  expect(state.doc.textBetween(0, state.doc.content.size, '/')).toBe('前文第一句/第二句后文')
  expect(undo(state, dispatch)).toBe(true)
  expect(state.doc.eq(doc)).toBe(true)
})

it('streams a continuation into one paragraph while preserving its following sibling', () => {
  const doc = testSchema.node('doc', null, [paragraph('上文'), paragraph(''), paragraph('后文')])
  let state = EditorState.create({ doc, plugins: [history(), aiHistoryPlugin()] })
  const target = continuationTarget(doc, 1)
  const read = aiTextChunks(true)
  const started = Date.now()
  const first = appendAIText(state, target, read('续'), undefined, started, true)
  state = state.apply(first.tr)
  expect(state.doc.textBetween(0, state.doc.content.size, '/')).toBe('上文/续/后文')
  const second = appendAIText(state, target, read('写\n\n第二句'), first.cursor, started, true)
  state = state.apply(second.tr)
  expect(state.doc.textBetween(0, state.doc.content.size, '/')).toBe('上文/续写 第二句/后文')
  expect(undo(state, tr => { state = state.apply(tr) })).toBe(true)
  expect(state.doc.eq(doc)).toBe(true)
})

it('uses the end of a whitespace-only selection as the insertion point', () => {
  const doc = testSchema.node('doc', null, [paragraph('前   后文')])
  const state = EditorState.create({ doc, selection: TextSelection.create(doc, 2, 5) })
  const target = aiTarget(state)
  expect(selectedAiText(target)).toBeUndefined()
  const { tr } = appendAIText(state, target, aiTextChunks(false)('新文案'), undefined, Date.now(), false)
  expect(tr.doc.textContent).toBe('前   新文案后文')
})

it('undoes generated plain text as one edit when it contains a URL across paragraph updates', () => {
  const editor = new Editor({ element: null, extensions: [StarterKit], content: { type: 'doc', content: [{ type: 'paragraph' }] } })
  const doc = editor.state.doc
  let state = EditorState.create({ doc, plugins: [...editor.extensionManager.plugins, aiHistoryPlugin()] })
  const target = aiTarget(state)
  const read = aiTextChunks(false)
  const started = Date.now()
  let cursor: number | undefined
  for (const delta of ['www.example.com', '\n\n下一段', '后续']) {
    const result = appendAIText(state, target, read(delta), cursor, started, false)
    state = state.apply(result.tr)
    cursor = result.cursor
  }
  expect(undo(state, tr => { state = state.apply(tr) })).toBe(true)
  expect(state.doc.eq(doc)).toBe(true)
  editor.destroy()
})

it('keeps the rewrite source highlighted without changing it until the selected text is replaced', () => {
  const doc = testSchema.node('doc', null, [paragraph('保留前文，替换此句，保留后文')])
  const highlight = aiRewriteHighlightPlugin()
  const state = EditorState.create({ doc, selection: TextSelection.create(doc, 6, 10), plugins: [highlight] })
  const target = aiTarget(state)
  const pending = state.apply(highlightAiRewrite(state, target))
  expect(pending.doc).toBe(doc)
  expect(highlight.getState(pending)?.find().map(({ from, to }) => [from, to])).toEqual([[6, 10]])
  expect(highlight.getState(pending.apply(highlightAiRewrite(pending)))?.find()).toEqual([])
  const replaced = pending.apply(insertCandidate(pending, target, ['新文案'], 'replace'))
  expect(replaced.doc.textContent).toBe('保留前文，新文案，保留后文')
  expect(highlight.getState(replaced)?.find()).toEqual([])
})

it('undoes several delayed paragraphs as one edit and keeps the following manual edit separate', () => {
  let state = EditorState.create({ schema: testSchema, plugins: [history(), aiHistoryPlugin()] })
  const dispatch = (tr: Transaction) => { state = state.apply(tr) }
  const time = Date.now() - 2000
  dispatch(appendAIParagraph(state, '第一段', 0, time))
  dispatch(appendAIParagraph(state, '第二段', 1, time))
  expect(state.doc.childCount).toBe(2)
  dispatch(state.tr.insertText('手动编辑', state.doc.content.size - 1))
  expect(undo(state, dispatch)).toBe(true)
  expect(state.doc.textContent).toBe('第一段第二段')
  expect(undo(state, dispatch)).toBe(true)
  expect(state.doc.textContent).toBe('')
})

it('continues below the heading and never reads or replaces following blocks', () => {
  const doc = testSchema.node('doc', null, [testSchema.node('heading', null, testSchema.text('小标题')), paragraph(''), paragraph('后文')])
  const state = EditorState.create({ doc, schema: testSchema })
  const target = continuationTarget(doc, 1)
  expect(target.heading).toBe('小标题')
  expect(target.blocks.map(block => block.text)).toEqual(['小标题'])
  const tr = insertContinuation(state, target satisfies AiTarget, '新的一段')
  expect(tr.doc.childCount).toBe(3)
  expect(tr.doc.textBetween(0, tr.doc.content.size, '/')).toBe('小标题/新的一段/后文')
  expect(continuationTarget(testSchema.node('doc', null, [paragraph('')]), 0).blocks).toEqual([])
})

it('undoes typing immediately after a continuation before undoing the continuation', () => {
  let state = EditorState.create({ schema: testSchema, plugins: [history(), aiHistoryPlugin()] })
  const dispatch = (tr: Transaction) => { state = state.apply(tr) }
  dispatch(insertContinuation(state, continuationTarget(state.doc, 0), '续写'))
  dispatch(state.tr.insertText('手写', state.selection.from))
  expect(undo(state, dispatch)).toBe(true)
  expect(state.doc.textContent).toBe('续写')
  expect(undo(state, dispatch)).toBe(true)
  expect(state.doc.textContent).toBe('')
})

it('never broadens a selected write or layout to the full draft after the selected revision changes', () => {
  const doc = testSchema.node('doc', null, [paragraph('第一段'), paragraph('第二段')])
  const state = EditorState.create({ schema: testSchema, doc, selection: TextSelection.create(doc, 1, 4) })
  const target = aiTarget(state, 'selection')
  const updated = state.apply(state.tr.insertText('改', 2))
  expect(retryAiTarget(state, target, 'format')).toBe(target)
  expect(retryAiTarget(updated, target, 'format')).toBeUndefined()
  expect(retryAiTarget(updated, target, 'write')).toBeUndefined()
  expect(retryAiTarget(updated, target, 'review')?.blocks.map(block => block.text)).toEqual(['第改一段', '第二段'])
})

it('limits a chat rewrite to the selected text or the paragraph containing the cursor', () => {
  const doc = testSchema.node('doc', null, [paragraph('原文'), paragraph('第二段'), paragraph('')])
  const target = (from: number, to = from) => rewriteTarget(EditorState.create({ doc, selection: TextSelection.create(doc, from, to) }))
  expect(selectedAiText(target(6))).toBe('第二段')
  expect(selectedAiText(target(5, 7))).toBe('第二')
  expect(selectedAiText(target(10))).toBeUndefined()
  const state = EditorState.create({ doc })
  expect(insertCandidate(state, target(6), ['改稿'], 'replace').doc.textContent).toBe('原文改稿')
})
