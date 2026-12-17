// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { QuestionCard, type Question } from './QuestionCard'

function render(questions: Question[], canAllow = true) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  const submit = vi.fn()
  const root = createRoot(document.body)
  act(() => root.render(<QuestionCard questions={questions} onSubmit={submit} onCancel={vi.fn()} canAllow={canAllow} />))
  const click = (selector: string, index = 0) => act(() => document.querySelectorAll<HTMLElement>(selector)[index].click())
  const next = () => click('button.ant-btn-primary')
  return { submit, click, next, close: () => act(() => root.unmount()) }
}
afterEach(() => vi.unstubAllGlobals())

it('授权默认不选，未选择资料无法确认扩大权限，拒绝可以继续', () => {
  const { submit, click, next, close } = render([{ id: 'a', text: '提供截图？', kind: 'access' }], false)
  expect(document.querySelector('input[type=radio]:checked')).toBeNull()
  next()
  expect(submit).not.toHaveBeenCalled()
  click('input[value=allow]')
  next()
  expect(submit).not.toHaveBeenCalled()
  click('input[value=deny]')
  next()
  expect(submit).toHaveBeenCalledWith([{ id: 'a', selected: ['deny'] }])
  close()
})

it('逐题保留单选与多选，支持自由回答并统一提交', () => {
  const options = [{ id: 'x', label: '简短', recommended: true }, { id: 'y', label: '详细' }]
  const { submit, click, next, close } = render([
    { id: 'a', text: '篇幅', kind: 'single', options },
    { id: 'b', text: '风格', kind: 'multiple', options },
    { id: 'c', text: '补充', kind: 'text' },
  ])
  click('input[value=x]')
  click('input[value=y]')
  next()
  click('input[value=x]')
  click('input[value=y]')
  click('button[aria-label=上一题]')
  expect(document.querySelector('input[value=y]:checked')).toBeTruthy()
  next()
  next()
  const textarea = document.querySelector('textarea')!
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(textarea, '自己决定')
    textarea.dispatchEvent(new Event('input', { bubbles: true }))
  })
  next()
  expect(submit).toHaveBeenCalledWith([{ id: 'a', selected: ['y'] }, { id: 'b', selected: ['x', 'y'] }, { id: 'c', text: '自己决定' }])
  close()
})
