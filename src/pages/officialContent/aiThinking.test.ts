import { Schema } from '@tiptap/pm/model'
import { EditorState } from '@tiptap/pm/state'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { AiResults } from './AiResults'
import { AiThinking } from './AiThinking'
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

it.each(['compose', 'write', 'format', 'review'] as const)('shows %s progress in the conversation without result tabs', stage => {
  const schema = new Schema({ nodes: { doc: { content: 'paragraph+' }, paragraph: { content: 'text*' }, text: {} } })
  const target = aiTarget(EditorState.create({ schema }))
  function Preview() {
    const ai = useAiEditing({ path: '/test', editor: null, locked: false, platform: true, onCreditActivity: () => {} })
    return createElement(AiResults, {
      ai: { ...ai, state: { status: 'running', request: { operation: stage }, stage: stage === 'compose' ? 'write' : stage, target,
        thinking: appendThinkingLine(emptyThinkingLine, '正在核对产品事实') } },
      editor: null, caretPopupVisible: true, locked: false, title: '',
      locateTitle: () => {},
    })
  }
  const html = renderToStaticMarkup(createElement(Preview))
  expect(html).toContain('正在核对产品事实')
  expect(html).not.toContain('AI 结果')
  expect(html).not.toContain('实时预览')
})

it('shows the estimate and stop control while writing without reasoning text', () => {
  const html = renderToStaticMarkup(createElement(AiThinking, {
    label: '写文案', credit: { enabled: true, points: '1234', status: 'estimated' }, stop: () => {},
  }))
  expect(html).toContain('正在写文案')
  expect(html).toContain('本次预计消耗 1,234 点')
  expect(html).toContain('停止')
  expect(html).not.toContain('等待模型返回')
})

it.each([true, false])('shows continuation progress in chat only when the caret popup is hidden (visible=%s)', visible => {
  const schema = new Schema({ nodes: { doc: { content: 'paragraph+' }, paragraph: { content: 'text*' }, text: {} } })
  const target = aiTarget(EditorState.create({ schema }))
  function Preview() {
    const ai = useAiEditing({ path: '/test', editor: null, locked: false, platform: true, onCreditActivity: () => {} })
    return createElement(AiResults, {
      ai: { ...ai, state: { status: 'running', request: { operation: 'continue' }, stage: 'continue', target,
        credit: { enabled: false, points: null, status: 'disabled' } } },
      editor: null, caretPopupVisible: visible, locked: false, title: '',
      locateTitle: () => {},
    })
  }
  expect(renderToStaticMarkup(createElement(Preview)).includes('本次不扣点')).toBe(!visible)
})

it('keeps partial chat output readable after an interruption', () => {
  const schema = new Schema({ nodes: { doc: { content: 'paragraph+' }, paragraph: { content: 'text*' }, text: {} } })
  const target = aiTarget(EditorState.create({ schema }))
  function Chat() {
    const ai = useAiEditing({ path: '/test', editor: null, locked: false, platform: true, onCreditActivity: () => {} })
    return createElement(AiResults, {
      ai: { ...ai, state: { status: 'error', request: { operation: 'compose' }, stage: 'write', target,
        output: '未完成的第一段', message: '连接已中断' } },
      editor: null, caretPopupVisible: false, locked: false, title: '', locateTitle: () => {},
    })
  }
  const html = renderToStaticMarkup(createElement(Chat))
  expect(html).toContain('查看生成内容')
  expect(html).toContain('未完成的第一段')
  expect(html).toContain('连接已中断')
})
