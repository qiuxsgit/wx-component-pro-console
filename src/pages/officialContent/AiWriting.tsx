import { CloseOutlined, DownOutlined, ThunderboltOutlined } from '@ant-design/icons'
import { Alert, Button, Dropdown, Input, Modal, Space } from 'antd'
import { useEditorState, type Editor } from '@tiptap/react'
import { useState, type KeyboardEvent } from 'react'
import type { AIOperation } from '../../lib/officialAi'
import { selectedAiText, type AiTarget } from './aiEditor'
import { AiPopup, type AiAnchor } from './AiPopup'
import type { AiEditingState } from './useAiEditing'

export type AiPrompt = { operation: 'write' | 'review' | 'draft' | 'compose'; target: AiTarget } |
  { operation: 'continue'; target: AiTarget; anchor: AiAnchor }

const labels = { write: '写文案', format: '智能排版', review: 'AI 审稿', draft: '生成初稿', continue: 'AI 续写', compose: 'AI 成稿' } as const

export function AiToolbar({ editor, locked, onAction, canCompose = false }: {
  editor: Editor; locked: boolean; onAction: (operation: Exclude<AIOperation, 'continue'>) => void; canCompose?: boolean
}) {
  const rewrite = useEditorState({ editor, selector: ({ editor: current }) => {
    const { doc, selection } = current.state
    return !selection.empty && !!doc.textBetween(selection.from, selection.to, '\n').trim()
  } })
  const operations = [canCompose && editor.isEmpty ? 'compose' : 'write', 'format', 'review'] as const
  return <Dropdown trigger={['click']} disabled={locked} menu={{ items: operations.map(key => ({ key,
    label: key === 'write' && rewrite ? '改稿' : labels[key], disabled: key === 'format' && editor.isEmpty })),
    onClick: ({ key }) => { const action = operations.find(operation => operation === key); if (action) onAction(action) },
  }}><Button size="small" disabled={locked} icon={<ThunderboltOutlined aria-hidden />} onMouseDown={event => event.preventDefault()}>
    AI 编辑 <DownOutlined aria-hidden />
  </Button></Dropdown>
}

export function AiWriting({ prompt, title, state, onClose, onSubmit }: {
  prompt: AiPrompt; title: string; state?: AiEditingState
  onClose: () => void; onSubmit: (instruction: string, direction: string) => void
}) {
  const [instruction, setInstruction] = useState('')
  const [direction, setDirection] = useState('')
  const isReview = prompt.operation === 'review'
  const compose = prompt.operation === 'compose'
  const isMac = /Mac/i.test(navigator.platform)
  const busy = state?.status === 'running'
  const continuation = prompt.operation === 'continue'
  const rewrite = prompt.operation === 'write' && !!selectedAiText(prompt.target)
  const paragraph = [...prompt.target.blocks].reverse().find(block => block.text.trim())?.text
  const context = prompt.target.heading || paragraph || title.trim()
  const canSubmit = !busy && (isReview || !!instruction.trim()) && (!continuation || !!context)
  const submit = () => { if (canSubmit) onSubmit(instruction.trim(), direction.trim()) }

  if (prompt.operation === 'continue') {
    if (busy) return null
    const issue = state?.request.operation === 'continue' && state.status === 'error' ? state.message : undefined
    function onKeyDown(event: KeyboardEvent<HTMLElement>) {
      if (event.nativeEvent.isComposing) return
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
      } else if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault()
        submit()
      }
    }
    return <AiPopup anchor={prompt.anchor} label="AI 续写" onDismiss={onClose} onKeyDown={onKeyDown}>
      <header className="oa-ai-popup-header"><h2>AI 续写</h2>
        <Button type="text" size="small" aria-label="关闭续写" icon={<CloseOutlined />} onClick={onClose} />
      </header>
      {context && <div className="oa-ai-context"><small>{prompt.target.heading || !paragraph ? '接着这个标题写' : '接着上文写'}</small><p>{context}</p></div>}
      <label className="oa-ai-prompt-label">续写要求<Input.TextArea rows={3} autoFocus value={instruction}
        placeholder="例如：接着介绍三款手冲的口味，语气轻松" onChange={event => setInstruction(event.target.value)} /></label>
      {!context && <p className="subtle">请先写标题或正文，再续写。</p>}
      {issue && <Alert type="error" showIcon title={issue} />}
      <div className="oa-ai-popup-actions">
        <Button size="small" aria-keyshortcuts="Escape" onClick={onClose}>取消 <kbd aria-hidden>Esc</kbd></Button>
        <Button size="small" type="primary" disabled={!canSubmit} onClick={submit} aria-keyshortcuts="Meta+Enter Control+Enter">
          {issue ? '重试续写' : '续写一段'} <kbd aria-hidden>{isMac ? '⌘ Enter' : 'Ctrl+Enter'}</kbd>
        </Button>
      </div>
    </AiPopup>
  }

  return <Modal open centered title={rewrite ? '改稿' : labels[prompt.operation]}
    okText={rewrite ? '生成改稿' : isReview ? '开始审稿' : compose || prompt.operation === 'draft' ? '生成初稿' : '开始写作'}
    cancelText="取消" onCancel={onClose} onOk={submit} okButtonProps={{ disabled: !canSubmit }}>
    <Space orientation="vertical" size={12} className="oa-ai-writing-form">
      <label className="oa-ai-prompt-label">{rewrite ? '改稿要求' : isReview ? '审稿要求（选填）' : compose ? '产品要点与写作要求' : '写作要求'}
        <Input.TextArea rows={4} autoFocus value={instruction} onChange={event => setInstruction(event.target.value)}
          placeholder={rewrite ? '写下选中内容需要怎么改' : isReview ? '例如：重点核对报名条件和容易误解的表述' : '写下主题、要点或要保留的事实'} />
      </label>
      <label className="oa-ai-prompt-label">{compose ? '目标读者与文案方向（选填）' : '文案方向（选填）'}<Input value={direction} onChange={event => setDirection(event.target.value)}
        placeholder="例如：写给第一次报名的店铺运营者，语气轻松" /></label>
    </Space>
  </Modal>
}
