import { history, undo } from '@tiptap/pm/history'
import { EditorState, TextSelection } from '@tiptap/pm/state'
import { getSchema } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { expect, it } from 'vitest'
import { BlockAppearance, TextAppearance } from './articleTypography'
import { previewLayout } from './aiLayout'
import { styleCommand, styleTransaction } from './articlePresets'

const schema = getSchema([StarterKit, BlockAppearance, TextAppearance])
const link = schema.mark('link', { href: 'https://example.org' })
const doc = schema.node('doc', null, [
  schema.node('paragraph', null, schema.text('第一句。第二句！', [link])),
  schema.node('paragraph', null, schema.text('中间')),
  schema.node('paragraph', null, schema.text('结尾')),
])
const start = EditorState.create({ doc, selection: TextSelection.create(doc, 6), plugins: [history()] })
const run = (text: string, state = start) => state.apply(styleCommand(state, text)!.tr!)

it.each([['引言', 'lead'], ['引用', 'blockquote'], ['提示框', 'callout']] as const)('shares %s across direct instructions, toolbar and preview', (name, preset) => {
  const after = run('把第一段改成' + name + '样式')
  expect(after.doc.eq(start.apply(styleTransaction(start, { preset })).doc)).toBe(true)
  expect(after.doc.eq(previewLayout(doc, [{ block: 0, style: preset }], new Set([0]))!.doc)).toBe(true)
  expect(after.doc.child(0).attrs.preset).toBe(preset)
  expect(after.doc.textContent).toBe(doc.textContent)
  expect(link.isInSet(after.doc.child(0).child(0).marks)).toBe(true)
  expect(undo(after, tr => expect(after.apply(tr).doc.eq(doc)).toBe(true))).toBe(true)
})

it('changes color independently of geometry and clears only the requested decoration', () => {
  const first = run('把第二段改为蓝色引言')
  const second = run('引言换成#dd8822', first)
  expect(second.doc.child(1).attrs).toMatchObject({ borderLeft: '4px solid #dd8822', fontSize: '17px', preset: 'lead' })
  expect(second.doc.child(1).attrs.background).not.toBe(first.doc.child(1).attrs.background)
  const cleared = run('去掉第二段的边框', second)
  expect(cleared.doc.child(1).attrs.borderLeft).toBeNull()
  expect(cleared.doc.child(1).attrs.background).toBe(second.doc.child(1).attrs.background)
  expect(run('第二段恢复正文', cleared).doc.eq(doc)).toBe(true)
  expect(run('最后一段加个提示框').doc.lastChild?.attrs.borderTop).toContain('3px solid')
  expect(run('这段改成引用').doc.firstChild?.attrs.preset).toBe('blockquote')
  expect(run('给这段加浅黄色背景').doc.firstChild?.attrs.background).toBe('#fff4cc')
})

it('respects the sentence, selected text and multi-paragraph selection', () => {
  const sentence = run('给这句话加下划线').doc.firstChild!
  expect(sentence.lastChild?.text).toBe('第二句！')
  expect(schema.marks.underline.isInSet(sentence.firstChild!.marks)).toBeFalsy()
  const selected = start.apply(start.tr.setSelection(TextSelection.create(doc, 2, 4)))
  expect(run('加下划线', selected).doc.firstChild?.child(1).text).toBe('一句')
  const multi = start.apply(start.tr.setSelection(TextSelection.create(doc, 2, 12)))
  const two = run('引言', multi)
  expect(two.doc.child(1).attrs.preset).toBe('lead')
  expect(two.doc.lastChild?.eq(doc.lastChild!)).toBe(true)
  expect(styleCommand(two, '引言换成蓝色')?.tr).toBeUndefined()
})

it('rejects bad targets and leaves open-ended instructions to the agent', () => {
  expect(styleCommand(start, '第10段改为引用')?.message).toContain('找不到')
  expect(styleCommand(start, '什么是引言')).toBeUndefined()
  expect(styleCommand(start, '帮我把整篇文章排得更有层次')).toBeUndefined()
})

it('keeps preset typography fixed when a model also suggests a different font', () => {
  const model = previewLayout(doc, [{ block: 0, style: 'lead', font_size: 23, font_family: 'monospace', accent: '#2563eb' }], new Set([0]))!
  expect(model.doc.eq(run('第1段设为蓝色引言').doc)).toBe(true)
})

it('adjusts individual colors and fonts and keeps border geometry on a reopened article', () => {
  const lead = run('这段改为引言')
  const text = run('把引言的文字颜色改成红色', lead)
  expect(text.doc.firstChild?.attrs).toMatchObject({ color: '#c03636', background: lead.doc.firstChild?.attrs.background })
  const frame = run('把这段的边框换成蓝色', text)
  expect(frame.doc.firstChild?.attrs.borderLeft).toBe('4px solid #2563eb')
  expect(run('把第一段的字体改成楷体').doc.firstChild?.attrs.fontFamily).toBe('KaiTi')
  expect(run('把第二段字号改为18px').doc.child(1).attrs.fontSize).toBe('18px')
  const afterSave = start.apply(start.tr.setNodeMarkup(0, undefined, { borderLeft: '3px solid rgb(36, 117, 104)' }))
  const top = afterSave.apply(styleTransaction(afterSave, { border: 'top' }))
  expect(top.doc.firstChild?.attrs.border).toMatch(/^1px solid #[a-f0-9]{6}$/)
})

it('does not treat prose or style questions as commands', () => {
  for (const text of ['正文', '引用是什么', '背景改成什么颜色好', '边框改为虚线', '把这段的背景换成渐变色', '重新写一下提示框', '第一段加一点引言内容', '去掉第一段', '把这句话改成蓝色']) {
    expect(styleCommand(start, text)).toBeUndefined()
  }
})
