import { FontSizeOutlined, PictureOutlined, SearchOutlined, ThunderboltOutlined } from '@ant-design/icons'
import { Input } from 'antd'
import { useId, useState, type KeyboardEvent } from 'react'
import { AiPopup, type AiAnchor } from './AiPopup'

export type SlashCommand = 'continue' | 'image' | 'heading' | 'quote'

const choices: { id: SlashCommand; label: string }[] = [
  { id: 'continue', label: 'AI 续写' }, { id: 'image', label: '快速配图' }, { id: 'heading', label: '设为小标题' }, { id: 'quote', label: '设为引用' },
]

export function AiSlashMenu({ anchor, canContinue, canImage, onDismiss, onLiteral, onCommand }: {
  anchor: AiAnchor; canContinue: boolean; canImage: boolean; onDismiss: () => void; onLiteral: () => void
  onCommand: (command: SlashCommand) => void
}) {
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const id = useId()
  const filtered = choices.filter(({ id, label }) => (canContinue || id !== 'continue') && (canImage || id !== 'image') && label.toLowerCase().includes(query.trim().toLowerCase()))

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
    <Input autoFocus variant="borderless" prefix={<SearchOutlined aria-hidden />} value={query} aria-label="搜索指令" placeholder="搜索指令"
      role="combobox" aria-expanded aria-controls={id} aria-activedescendant={filtered[active] ? `${id}-${filtered[active].id}` : undefined}
      onChange={event => { setQuery(event.target.value); setActive(0) }} onKeyDown={onKeyDown} />
    <div className="oa-ai-slash-menu" id={id} role="listbox" aria-label="可用指令">
      {filtered.map((choice, index) => <button type="button" id={`${id}-${choice.id}`} key={choice.id} role="option"
        aria-selected={index === active} tabIndex={-1} onMouseMove={() => setActive(index)} onClick={() => onCommand(choice.id)}>
        <span className="oa-command-icon">{choice.id === 'continue' ? <ThunderboltOutlined /> : choice.id === 'image' ? <PictureOutlined /> : choice.id === 'heading' ? <FontSizeOutlined /> : '❝'}</span>
        <span>{choice.label}<small>{choice.id === 'continue' ? '从当前段落继续写作' : choice.id === 'image' ? '根据当前段落生成插图' : choice.id === 'heading' ? '突出当前段落的标题' : '将当前段落设为引用'}</small></span>
        {index === active && <kbd aria-hidden>↵</kbd>}
      </button>)}
    </div>
    {!filtered.length && <span className="subtle">没有匹配的指令</span>}
  </AiPopup>
}
