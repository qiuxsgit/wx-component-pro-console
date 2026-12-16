import { DownOutlined, LinkOutlined, PlusOutlined } from '@ant-design/icons'
import { Button } from 'antd'
import { useState, type KeyboardEvent, type PointerEvent } from 'react'
import { moveMenu, type MenuButton, type MenuPath } from '../../lib/officialMenu'

interface Drag { pointer?: number; parent?: number; index: number; target?: number }
const position = (parent: number | undefined, index: number): MenuPath => parent === undefined ? [index] : [parent, index]

export function MenuTree({ button, selected, select, readOnly, add, update }: {
  button: MenuButton[]; selected: MenuPath; select: (path: MenuPath) => void; readOnly: boolean
  add: (parent?: number) => void; update: (buttons: MenuButton[], path: MenuPath) => void
}) {
  const [drag, setDrag] = useState<Drag>()
  function drop({ parent, index, target }: Drag) {
    setDrag(undefined)
    if (target === undefined) return
    const dest = position(parent, target)
    const next = moveMenu(button, selected, position(parent, index), dest)
    if (button !== next.button) update(next.button, next.selected)
    document.querySelector<HTMLElement>('[data-grip="' + dest.join('-') + '"]')?.focus()
  }
  function pointerTarget(e: PointerEvent, d: Drag) {
    const branch = d.parent === undefined
    const node = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>(branch ? '[data-branch]' : '[data-child]')
    if (!node || (!branch && node.dataset.parent !== String(d.parent))) return
    const index = Number(branch ? node.dataset.branch : node.dataset.child)
    const rect = node.getBoundingClientRect()
    const gap = index + Number(e.clientY >= rect.top + rect.height / 2)
    return gap > d.index ? gap - 1 : gap
  }
  function keyDown(e: KeyboardEvent, start: Drag, length: number) {
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault()
      if (drag) drop(drag)
      else setDrag(start)
    } else if (drag && ['ArrowDown', 'ArrowUp'].includes(e.key)) {
      e.preventDefault()
      const next = (drag.target ?? drag.index) + (e.key === 'ArrowDown' ? 1 : -1)
      if (next >= 0 && next < length) setDrag({ ...drag, target: next })
    }
  }
  function line(index: number, parent?: number) {
    if (!drag || drag.index === drag.target || drag.parent !== parent || drag.target !== index) return ''
    return index > drag.index ? ' om-after' : ' om-before'
  }
  function row(item: MenuButton, index: number, parent?: number) {
    const path = position(parent, index)
    const current = path.join('-') === selected.join('-')
    const active = drag?.parent === parent && drag?.index === index
    const start = { parent, index, target: index }
    const name = item.name || '未命名菜单'
    return <div key={index} data-parent={parent} data-child={parent === undefined ? undefined : index}
      className={'om-node' + (current ? ' om-current' : '') + (active ? ' om-moving' : '') + (parent === undefined ? '' : ' om-child' + line(index, parent))}>
      {!readOnly && <button className="om-grip" aria-label={'拖动排序 ' + name} aria-pressed={active} data-grip={path.join('-')}
        title="空格或回车开始和放置，上下方向键调整顺序，Esc 取消"
        onPointerDown={e => {
          if (drag || e.button !== 0) return
          e.currentTarget.focus()
          e.currentTarget.setPointerCapture(e.pointerId)
          setDrag({ ...start, pointer: e.pointerId })
        }}
        onPointerMove={e => { if (active && drag?.pointer === e.pointerId) setDrag({ ...drag, target: pointerTarget(e, drag) }) }}
        onPointerUp={e => { if (active && drag?.pointer === e.pointerId) drop({ ...drag, target: pointerTarget(e, drag) }) }}
        onLostPointerCapture={() => setDrag(undefined)} onBlur={() => setDrag(undefined)}
        onKeyDown={e => keyDown(e, start, parent === undefined ? button.length : button[parent].sub_button!.length)} />}
      <button className="om-item" aria-pressed={current} title={name} onClick={() => select(path)}>
        {item.sub_button?.length ? <DownOutlined /> : item.type === 'view' ? <LinkOutlined /> : '◇'}<span>{name}</span>
      </button>
    </div>
  }
  return <div className="om-tree" onKeyDown={e => { if (e.key === 'Escape') setDrag(undefined) }}>
    <div className="om-bar">菜单结构<small>{button.length} / 3</small></div>
    {!readOnly && <small role="status">{drag ? drag.target === undefined ? '仅可在同级内排序' : '移至第 ' + (drag.target + 1) + ' 项 · Esc 取消' : '拖动手柄调整同级顺序'}</small>}
    {button.map((b, i) => <div key={i} data-branch={i} className={'om-branch' + line(i)}>
      {row(b, i)}
      {b.sub_button?.map((child, j) => row(child, j, i))}
      {!readOnly && !!b.sub_button?.length && b.sub_button.length < 5 &&
        <Button type="link" icon={<PlusOutlined />} onClick={() => add(i)}>添加子菜单</Button>}
    </div>)}
    {!readOnly && button.length < 3 && <Button data-field="add" block type="dashed" icon={<PlusOutlined />} onClick={() => add()}>添加一级菜单</Button>}
  </div>
}
