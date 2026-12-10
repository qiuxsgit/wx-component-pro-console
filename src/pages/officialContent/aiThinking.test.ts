import { expect, it } from 'vitest'
import { appendThinkingLine, emptyThinkingLine } from './thinkingLine'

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
