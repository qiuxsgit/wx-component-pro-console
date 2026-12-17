import { Button, Checkbox, Input, Radio, Space } from 'antd'
import { useState, type ReactNode } from 'react'

export type Question = {
  id: string
  text: string
  kind: 'single' | 'multiple' | 'text' | 'access'
  options?: { id: string; label: string; detail?: string; recommended?: boolean }[]
}
export type Answer = { id: string; selected?: string[]; text?: string }

export function QuestionCard({ questions, access, canAllow, busy, onSubmit, onCancel }: {
  questions: Question[]
  access?: ReactNode
  canAllow?: boolean
  busy?: boolean
  onSubmit: (answers: Answer[]) => void
  onCancel: () => void
}) {
  const [index, setIndex] = useState(0)
  const [answers, setAnswers] = useState<Answer[]>(() => questions.map(({ id }) => ({ id })))
  const question = questions[index]
  const answer = answers[index]
  const last = index === questions.length - 1
  const permission = question.kind === 'access'
  const allow = permission && answer.selected?.[0] === 'allow'
  const ready = (answer.selected?.length || answer.text?.trim()) && (!allow || canAllow)
  function change(next: Partial<Answer>) {
    setAnswers(items => items.map((item, i) => i === index ? { ...item, ...next } : item))
  }
  const options = question.options?.map(({ id, label, detail, recommended }) => ({
    value: id, label: <span>{label}{recommended && '（推荐）'}{detail && <small className="subtle"> · {detail}</small>}</span>,
  }))
  return <Space orientation="vertical" style={{ width: '100%' }}>
    <strong>{questions.length > 1 && (index + 1) + ' / ' + questions.length + ' · '}{question.text}</strong>
    {permission || question.kind === 'single' ?
      <Radio.Group disabled={busy} orientation="vertical" value={answer.selected?.[0]}
        options={permission ? [{ value: 'deny', label: '仅使用现有资料' }, { value: 'allow', label: '允许查阅所选资料' }] : options}
        onChange={e => change({ selected: [e.target.value] })} /> :
      question.kind === 'multiple' && <Checkbox.Group disabled={busy} options={options} value={answer.selected ?? []}
        onChange={selected => change({ selected })} />}
    {allow && access && <fieldset disabled={busy} style={{ margin: 0, padding: 0, border: 0, minWidth: 0 }}>
      {access}
    </fieldset>}
    {!permission && <Input.TextArea key={question.id} rows={2} aria-label="自由回答" disabled={busy}
      placeholder={question.kind === 'text' ? '输入回答' : '也可以自行回答或补充'} value={answer.text ?? ''}
      onChange={e => change({ text: e.target.value })} />}
    <Space wrap>
      <Button size="small" type="text" disabled={busy} onClick={onCancel}>取消任务</Button>
      {index > 0 && <Button size="small" aria-label="上一题" disabled={busy} onClick={() => setIndex(index - 1)}>上一题</Button>}
      <Button size="small" type="primary" disabled={busy || !ready}
        onClick={() => last ? onSubmit(answers) : setIndex(index + 1)}>{last ? '提交回答' : '下一题'}</Button>
    </Space>
  </Space>
}
