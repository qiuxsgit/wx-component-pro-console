import { history, undo } from '@tiptap/pm/history'
import { Schema } from '@tiptap/pm/model'
import { EditorState, TextSelection, type Transaction } from '@tiptap/pm/state'
import { expect, it } from 'vitest'
import { aiHistoryPlugin, aiTarget, appendAIParagraph, continuationTarget, insertContinuation, retryAiTarget, type AiTarget } from './aiEditor'

export const testSchema = new Schema({ nodes: {
  doc: { content: 'block+' }, paragraph: { group: 'block', content: 'inline*' },
  heading: { group: 'block', content: 'inline*', attrs: { level: { default: 2 } } },
  bulletList: { group: 'block', content: 'listItem+' }, orderedList: { group: 'block', content: 'listItem+' },
  listItem: { content: 'paragraph block*' }, blockquote: { group: 'block', content: 'block+' },
  image: { group: 'block', attrs: { src: {} } }, text: { group: 'inline' }, hardBreak: { group: 'inline', inline: true },
}, marks: { bold: {}, link: { attrs: { href: {} } } } })

const paragraph = (s: string) => testSchema.node('paragraph', null, s ? testSchema.text(s) : undefined)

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
