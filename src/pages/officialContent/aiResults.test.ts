import { Schema } from '@tiptap/pm/model'
import { EditorState } from '@tiptap/pm/state'
import { expect, it } from 'vitest'
import { previewLayout } from './aiLayout'
import { movedIssueRange, resolveIssue } from './aiReview'

const schema = new Schema({ nodes: {
  doc: { content: 'block+' }, paragraph: { group: 'block', content: 'inline*' },
  heading: { group: 'block', content: 'inline*', attrs: { level: { default: 2 } } },
  orderedList: { group: 'block', content: 'listItem+' }, listItem: { content: 'paragraph block*' },
  image: { group: 'block', attrs: { src: {} } }, text: { group: 'inline' },
}, marks: { bold: {}, link: { attrs: { href: {} } } } })

it('merges consecutive numbered entries, preserving image and link attributes and source issue ranges', () => {
  const anchor = schema.marks.link.create({ href: 'https://example.com' })
  const p = (text: string) => schema.node('paragraph', null, schema.text(text, [anchor]))
  const image = schema.node('image', { src: 'https://mmbiz.qpic.cn/example' })
  const original = schema.node('doc', null, [p('☕ 试喝'), p('第二条'), p('☕ 试喝'), image])
  const changes = [0, 1, 2].map(block => ({ block, style: 'ordered_list' as const }))
  const result = previewLayout(original, changes, new Set([0, 1, 2]))!
  expect(result.doc.firstChild?.childCount).toBe(3)
  expect(result.doc.lastChild).toBe(image)
  expect(result.doc.firstChild?.firstChild?.firstChild?.firstChild?.marks).toEqual([anchor])
  expect(resolveIssue(result.doc, { block: 2, field: 'body', kind: 'verify', quote: '☕ 试喝', reason: '核实来源' }, result.blockRanges)?.from)
    .toBeGreaterThan(result.blockRanges.get(0)!.to)
  expect(previewLayout(original, changes, new Set([0, 1]))).toBeUndefined()
})

it('matches text across marks using editor positions and refuses ambiguous matches inside one block', () => {
  const node = schema.node('paragraph', null, [schema.text('😀先'), schema.text('試喝', [schema.marks.bold.create()]), schema.text('。試喝')])
  const doc = schema.node('doc', null, [node])
  const issue = { block: 0, field: 'body', kind: 'typo', reason: '简体' } as const
  const ranges = new Map([[0, { from: 0, to: node.nodeSize }]])
  expect(resolveIssue(doc, { ...issue, quote: '先試喝' }, ranges)).toEqual({ from: 3, to: 6 })
  expect(resolveIssue(doc, { ...issue, quote: '試喝' }, ranges)).toBeUndefined()
})

it('invalidates overlapping review anchors instead of matching replacement text elsewhere in the same paragraph', () => {
  const before = '甲组周一，乙组周二'
  const after = '甲组周三，乙组周一'
  const node = schema.node('paragraph', null, schema.text(`${before}。丙组周三`))
  const doc = schema.node('doc', null, [node])
  const ranges = new Map([[0, { from: 0, to: node.nodeSize }]])
  const issue = { block: 0, field: 'body', kind: 'expression', reason: '调整安排' } as const
  const original = resolveIssue(doc, { ...issue, quote: '周一' }, ranges)
  const later = resolveIssue(doc, { ...issue, quote: '丙组周三' }, ranges)
  const changed = { from: 1, to: before.length + 1 }
  const tr = EditorState.create({ doc, schema }).tr.insertText(after, changed.from, changed.to)
  expect(resolveIssue(tr.doc, { ...issue, quote: '周一' }, ranges)).toBeDefined()
  expect(movedIssueRange(original, changed, tr.mapping)).toBeUndefined()
  expect(movedIssueRange(later, changed, tr.mapping)).toEqual(later)
})
