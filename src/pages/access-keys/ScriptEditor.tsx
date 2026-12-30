import { useImperativeHandle, useRef, useState, type Ref } from 'react'
import { Button, Input, Space, Typography } from 'antd'
import { ScriptError } from '../../lib/keyPolicies'
import './editor.css'

export type ScriptHandle<T> = { read: (draft?: boolean) => T | undefined }
type Reference = { title: string; items: { name: string; code: string }[] }

export function ScriptEditor<T>({ ref, title, text, onChange, parse, references, readOnly }: {
  ref: Ref<ScriptHandle<T>>; title: string; text: string; onChange: (text: string) => void
  parse: (text: string, draft: boolean) => T; references: Reference[]; readOnly?: boolean
}) {
  const [query, setQuery] = useState('')
  const [error, setError] = useState('')
  const [valid, setValid] = useState(false)
  const area = useRef<HTMLTextAreaElement>(null)
  const lines = useRef<HTMLPreElement>(null)
  const highlight = useRef<HTMLPreElement>(null)
  function read(draft = false) {
    try {
      const data = parse(text, draft)
      setError('')
      return data
    } catch (cause) {
      if (!(cause instanceof ScriptError)) throw cause
      setError(cause.message)
      setValid(false)
      const input = area.current!
      input.focus()
      input.setSelectionRange(cause.offset, cause.offset + 1)
      const line = text.slice(0, cause.offset).split('\n').length - 1
      input.scrollTop = Math.max(0, line * 21 - input.clientHeight / 2)
    }
  }
  useImperativeHandle(ref, () => ({ read }))
  function edit(value: string) {
    setValid(false)
    setError('')
    onChange(value)
  }
  const groups = references.map(group => ({ ...group, items: group.items.filter(item =>
    (item.name + ' ' + item.code).toLowerCase().includes(query.trim().toLowerCase())) })).filter(group => group.items.length)
  return <div className="key-script">
    <section className="key-pane key-json">
      <header>{title} · JSON<Space>
        {!readOnly && <Button size="small" onClick={() => { if (read(true)) edit(JSON.stringify(JSON.parse(text), null, 2)) }}>格式化</Button>}
        <Button size="small" onClick={() => setValid(read() !== undefined)}>校验</Button>
      </Space></header>
      <div className="key-code">
        <pre ref={lines} aria-hidden>{text.split('\n').map((_, i) => i + 1).join('\n') + '\n'}</pre>
        <pre ref={highlight} aria-hidden>{text.split(/("(?:\\.|[^"\\])*")/g).map((s, i, parts) =>
          i % 2 ? <span key={i} className={/^\s*:/.test(parts[i + 1]) ? 'attr' : 'lit'}>{s}</span> : s)}{'\n'}</pre>
        <textarea ref={area} aria-label={title + ' JSON'} autoFocus spellCheck={false} wrap="off" value={text} readOnly={readOnly}
          onChange={event => edit(event.target.value)} onScroll={event => {
            highlight.current!.scrollTop = lines.current!.scrollTop = event.currentTarget.scrollTop
            highlight.current!.scrollLeft = event.currentTarget.scrollLeft
          }} />
      </div>
      <div aria-live="polite"><Typography.Text type={error ? 'danger' : 'success'}>{error || (valid && '校验通过')}</Typography.Text></div>
    </section>
    <section className="key-pane">
      <header>{references.length === 1 ? '权限代码' : '策略与账号'}<Input size="small" aria-label="搜索代码参考" placeholder="搜索" allowClear
        value={query} onChange={event => setQuery(event.target.value)} /></header>
      <div className="key-reference">
        {groups.length ? groups.map(group => <section key={group.title}><b>{group.title}</b>
          {group.items.map(item => <div key={item.code}><small>{item.name}</small><Typography.Text code copyable>{item.code}</Typography.Text></div>)}
        </section>) : '无匹配项'}
      </div>
    </section>
  </div>
}
