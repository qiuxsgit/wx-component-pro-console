import { LeftOutlined, EllipsisOutlined } from '@ant-design/icons'
import type { MenuButton, MenuPath } from '../../lib/officialMenu'

export function MenuPreview({ button, selected, select, name, source }: {
  button: MenuButton[]; selected: MenuPath; select: (path: MenuPath) => void; name: string; source?: string
}) {
  const [i, j] = selected
  const children = button[i]?.sub_button
  const align = i === 0 ? 'start' : i === button.length - 1 ? 'end' : 'center'
  return <div className="om-preview">
    <div className="om-bar">手机预览<small>{source}</small></div>
    <div className="om-phone">
      <div className="om-bar"><LeftOutlined /><span>{name}</span><EllipsisOutlined /></div>
      {!!children?.length && <div className="om-pop" style={{ alignSelf: align }}>
        {children.map((b, k) => <button key={k} title={b.name} aria-pressed={j === k} onClick={() => select([i, k])}>{b.name || '未命名菜单'}</button>)}
      </div>}
      <div className="om-foot">
        {button.map((b, k) => <button key={k} title={b.name} aria-pressed={i === k} onClick={() => select([k])}>{b.name || '未命名菜单'}</button>)}
      </div>
    </div>
    <small>点击菜单查看对应配置</small>
  </div>
}
