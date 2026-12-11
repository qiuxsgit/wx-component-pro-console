import { Schema } from '@tiptap/pm/model'
import { EditorState } from '@tiptap/pm/state'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { AiResults } from './AiResults'
import { aiTarget } from './aiEditor'
import { appendThinkingLine, emptyThinkingLine } from './thinkingLine'
import { useAiEditing } from './useAiEditing'

it('keeps the current line across chunks and replaces it at the next nonempty line', () => {
  const first = appendThinkingLine(emptyThinkingLine, '核对')
  const continued = appendThinkingLine(first, '时间')
  expect(continued?.text).toBe('核对时间')
  expect(continued?.revision).toBe(first?.revision)
  const pending = appendThinkingLine(continued, '\r')
  expect(pending?.text).toBe('核对时间')
  const latest = appendThinkingLine(pending, '\n\n  再检查地点\n最后一行')
  expect(latest).toMatchObject({ text: '最后一行', revision: 2 })
})

it('bounds long lines by Unicode code points and ignores text after the float closes', () => {
  const newest = '😀'.repeat(240)
  expect(appendThinkingLine(emptyThinkingLine, '旧字' + newest)?.text).toBe(newest)
  expect(appendThinkingLine(undefined, '迟到的思考')).toBeUndefined()
})

it.each([
  ['write', 'preview'], ['format', 'preview'], ['write', 'results'], ['format', 'results'],
] as const)('shows AI compose thinking for %s in the %s tab', (stage, tab) => {
  const schema = new Schema({ nodes: { doc: { content: 'paragraph+' }, paragraph: { content: 'text*' }, text: {} } })
  const target = aiTarget(EditorState.create({ schema }))
  function Preview() {
    const ai = useAiEditing({ path: '/test', editor: null, locked: false, platform: true, onCreditActivity: () => {} })
    return createElement(AiResults, {
      ai: { ...ai, state: { status: 'running', request: { operation: 'compose' }, stage, target,
        thinking: appendThinkingLine(emptyThinkingLine, '正在核对产品事实') } },
      editor: null, caretPopupVisible: false, caretThinking: false, locked: false, title: '', tab,
      onTabChange: () => {}, onStop: () => {}, preview: () => null, locateTitle: () => {},
    })
  }
  expect(renderToStaticMarkup(createElement(Preview))).toContain('正在核对产品事实')
})
