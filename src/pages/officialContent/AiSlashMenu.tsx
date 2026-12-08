import { Input } from 'antd'
import { useId, useState, type KeyboardEvent } from 'react'
import { AiPopup, type AiAnchor } from './AiPopup'

export type SlashCommand = 'continue' | 'heading' | 'quote'

const choices: { id: SlashCommand; label: string }[] = [
  { id: 'continue', label: 'AI 续写' }, { id: 'heading', label: '设为小标题' }, { id: 'quote', label: '设为引用' },
]

export function AiSlashMenu({ anchor, canContinue, onDismiss, onLiteral, onCommand }: {
  anchor: AiAnchor; canContinue: boolean; onDismiss: () => void; onLiteral: () => void
  onCommand: (command: SlashCommand) => void
}) {
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const id = useId()
  const filtered = choices.filter(({ id, label }) => (canContinue || id !== 'continue') && label.toLowerCase().includes(query.trim().toLowerCase()))

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Escape') {
      event.preventDefault()
      onLiteral()
      return
    }
    if (!filtered.length) return
    if (event.key === 'Enter') {
      event.preventDefault()
      onCommand(filtered[active].id)
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      setActive(index => (index + (event.key === 'ArrowDown' ? 1 : -1) + filtered.length) % filtered.length)
    }
  }

  return <AiPopup menu anchor={anchor} label="正文指令" onDismiss={onDismiss}>
    <Input autoFocus size="small" prefix="/" value={query} aria-label="搜索指令" placeholder="搜索指令"
      role="combobox" aria-expanded aria-controls={id} aria-activedescendant={filtered[active] ? `${id}-${filtered[active].id}` : undefined}
      onChange={event => { setQuery(event.target.value); setActive(0) }} onKeyDown={onKeyDown} />
    <div className="oa-ai-slash-menu" id={id} role="listbox" aria-label="可用指令">
      {filtered.map((choice, index) => <button type="button" id={`${id}-${choice.id}`} key={choice.id} role="option"
        aria-selected={index === active} tabIndex={-1} onMouseEnter={() => setActive(index)} onClick={() => onCommand(choice.id)}>{choice.label}</button>)}
    </div>
    {!filtered.length && <span className="subtle">没有匹配的指令</span>}
  </AiPopup>
}
