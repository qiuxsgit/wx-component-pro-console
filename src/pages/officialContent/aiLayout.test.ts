import { getSchema } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import TextAlign from '@tiptap/extension-text-align'
import { expect, it } from 'vitest'
import { EditorState, TextSelection } from '@tiptap/pm/state'
import { aiTarget } from './aiEditor'
import { planArticleLayout, previewLayout } from './aiLayout'
import { BlockAppearance, TextAppearance, generalArticleLayout, inlineStyleAllowed } from './articleTypography'

const schema = getSchema([StarterKit, TextAlign.configure({ types: ['paragraph', 'heading'] }), BlockAppearance, TextAppearance])

it('keeps the lead distinct from a quotation and carries its styling through compose', () => {
  const original = schema.node('doc', null, [schema.node('paragraph', null, schema.text('假期来读书。'))])
  const result = previewLayout(original, [{
    block: 0, style: 'lead', border: 'left', border_color: '#167765', background: '#effaf7', align: 'center',
  }], new Set([0]))!
  const lead = generalArticleLayout(result.doc).child(0)
  expect(lead.type.name).toBe('paragraph')
  expect(lead.attrs).toMatchObject({
    fontFamily: 'serif', fontSize: '17px', textAlign: 'center', background: '#effaf7',
    borderLeft: '4px solid #167765', padding: '13px 15px',
  })
  expect(original.textContent).toBe(result.doc.textContent)
  expect(original.child(0).attrs.borderLeft).toBeNull()
})

it('emphasizes only exact words across links and existing marks, keeping the remaining paragraph intact', () => {
  const link = schema.mark('link', { href: 'https://example.com' })
  const old = schema.mark('oaTextAppearance', { fontSize: '14px' })
  const original = schema.node('doc', null, [schema.node('paragraph', null, [
    schema.text('📚请在本'), schema.text('周五', [link, old]), schema.text('前报名。'),
  ])])
  const result = previewLayout(original, [{
    block: 0, border: 'box', highlights: [
      { quote: '本周五', color: '#AB3020', underline: true }, { quote: '报名', bold: true, background: '#fff3cc' },
    ],
  }], new Set([0]))!
  const p = result.doc.child(0)
  expect(p.textContent).toBe(original.textContent)
  expect(p.attrs.border).toContain('1px solid')
  expect(p.child(0).marks).toHaveLength(0)
  expect(p.child(1).text).toBe('本')
  expect(schema.marks.underline.isInSet(p.child(1).marks)).toBeTruthy()
  expect(link.isInSet(p.child(2).marks)).toBe(true)
  expect(schema.marks.oaTextAppearance.isInSet(p.child(2).marks)?.attrs).toMatchObject({ fontSize: '14px', color: '#AB3020' })
  expect(p.child(3).text).toBe('前')
  expect(p.child(3).marks).toHaveLength(0)
  expect(schema.marks.bold.isInSet(p.child(4).marks)).toBeTruthy()
  expect(p.child(5).marks).toHaveLength(0)
})

it('does not guess when a highlight is missing or ambiguous', () => {
  const doc = schema.node('doc', null, schema.node('paragraph', null, schema.text('周五，周五')))
  for (const quote of ['周五', '周六']) {
    expect(previewLayout(doc, [{ block: 0, highlights: [{ quote, bold: true }] }], new Set([0]))).toBeUndefined()
  }
})

it('allows only supported decorations when reopening an article', () => {
  expect(inlineStyleAllowed('p', 'border-left', '3px solid rgb(22, 119, 101)')).toBe(true)
  expect(inlineStyleAllowed('p', 'padding', '12px')).toBe(true)
  expect(inlineStyleAllowed('span', 'background-color', '#fff3cc')).toBe(true)
  expect(inlineStyleAllowed('span', 'font-family', 'serif')).toBe(true)
  expect(inlineStyleAllowed('span', 'border', '1px solid #fff')).toBe(false)
  expect(inlineStyleAllowed('p', 'border', 'url(icon)')).toBe(false)
})


const paragraph = (text: string) => schema.node('paragraph', { fontSize: '16px' }, schema.text(text))
const steps = schema.node('orderedList', { start: 3 }, [
  schema.node('listItem', null, paragraph('操作从注册入口开始。用浏览器打开注册页。')),
  schema.node('listItem', null, paragraph('走到主体类型这一步，选“个人”，再提交。')),
])
const article = schema.node('doc', null, [
  paragraph('想开发微信小程序，很多人第一件事是打开电脑写页面。'),
  paragraph('这一项选“个人”，注册出来的就是个人主体的小程序账号。'),
  steps, paragraph('打开注册页面，按提示填写提交。'),
])

it('gives a sparse automatic layout a visible lead, key decision and step hierarchy', () => {
  const plan = planArticleLayout(aiTarget(EditorState.create({ doc: article })), { operation: 'format' })
  expect(plan.request.blocks?.map(b => b.kind)).toEqual(Array(5).fill('paragraph'))
  expect(plan.request.direction).toBeUndefined()
  expect(plan.request.list_items).toEqual([2, 3])
  const result = plan.preview([
    { block: 0, style: 'lead' },
    { block: 1, highlights: [{ quote: '选“个人”', bold: true, color: '#24715F' }] },
    { block: 2, style: 'ordered_list', highlights: [{ quote: '注册入口', bold: true }] },
    { block: 3, highlights: [{ quote: '选“个人”', underline: true }] },
    { block: 4, background: '#F1F7F5', border: 'left', border_color: '#24715F' },
  ])!
  const doc = result.doc
  expect(doc.textContent).toBe(article.textContent)
  expect(doc.child(0).attrs).toMatchObject({ borderLeft: '4px solid #247568', padding: '13px 15px' })
  expect(doc.child(0).attrs.background).toBeTruthy()
  expect(schema.marks.oaTextAppearance.isInSet(doc.child(1).child(1).marks)?.attrs.background).toBeTruthy()
  expect(doc.child(2).attrs.start).toBe(3)
  expect(doc.child(2).childCount).toBe(2)
  expect(doc.child(2).child(0).child(0).child(1).text).toBe('注册入口')
  expect(schema.marks.underline.isInSet(doc.child(2).child(1).child(0).child(1).marks)).toBeTruthy()
  expect(doc.child(3).attrs.background).toBe('#F1F7F5')
  expect(article.child(0).attrs.background).toBeNull()
  expect(plan.preview([])?.doc.eq(article)).toBe(true)
})

it('limits formatting to the selected item and respects a request for underline alone', () => {
  const start = article.child(0).nodeSize + article.child(1).nodeSize + 1 + steps.child(0).nodeSize + 2
  const state = EditorState.create({ doc: article, selection: TextSelection.create(article, start, start + 2) })
  const plan = planArticleLayout(aiTarget(state, 'selection'), { operation: 'format', instruction: '只加下划线' })
  expect(plan.request.blocks).toHaveLength(1)
  expect(plan.request.instruction).toBe('只加下划线')
  const block = plan.request.blocks![0].id
  expect(plan.preview([{ block: block + 1, bold: true }])).toBeUndefined()
  const result = plan.preview([{ block, highlights: [{ quote: '选“个人”', underline: true }] }])!
  expect(result.doc.child(0).eq(article.child(0))).toBe(true)
  expect(result.doc.child(2).child(0).eq(steps.child(0))).toBe(true)
  expect(result.doc.child(2).child(1).child(0).child(1).marks.map(m => m.type.name)).toEqual(['underline'])
})

it('styles a tutorial opening and short step labels even if the model only finds a decision', () => {
  const plan = planArticleLayout(aiTarget(EditorState.create({ doc: article })), { operation: 'format' })
  const result = plan.preview([{ block: 1, highlights: [{ quote: '选“个人”', bold: true }] }])!
  expect(result.doc.child(0).attrs.borderLeft).toBeTruthy()
  const firstStep = result.doc.child(2).child(0).child(0)
  expect(firstStep.child(0).text).toBe('操作从注册入口开始')
  expect(schema.marks.bold.isInSet(firstStep.child(0).marks)).toBeTruthy()
  expect(firstStep.child(1).marks).toHaveLength(0)
})

it('honors a preset inside an existing list without losing numbering', () => {
  const plan = planArticleLayout(aiTarget(EditorState.create({ doc: article })), { operation: 'format', instruction: '用提示框标记关键步骤' })
  const result = plan.preview([{ block: 2, style: 'callout', accent: '#247568' }])!
  expect(result.doc.child(2).attrs.start).toBe(3)
  expect(result.doc.child(2).firstChild?.firstChild?.attrs.preset).toBe('callout')
  expect(result.doc.textContent).toBe(article.textContent)
})
