import { BorderOutlined, DownOutlined, InfoCircleOutlined, RollbackOutlined } from '@ant-design/icons'
import { useEditorState, type Editor } from '@tiptap/react'
import { Button, ColorPicker, Dropdown, Segmented } from 'antd'
import { useState } from 'react'
import { borderKind, borders, defaultAccent, lineColor, presets, styleTransaction, type StyleAction } from './articlePresets'

const channels = { accent: '主色', color: '文字', line: '边框', background: '背景' }
const reset = { accent: '恢复默认配色', color: '恢复文字颜色', line: '无边框', background: '无背景' }
type Channel = keyof typeof channels
const icons = { lead: <span aria-hidden className="oa-lead-icon" />, blockquote: <span aria-hidden className="oa-quote-icon">❝</span>, callout: <InfoCircleOutlined /> }

export function PresetToolbar({ editor, locked }: { editor: Editor; locked?: boolean }) {
  const [channel, setChannel] = useState<Channel>('accent')
  const attrs = useEditorState({ editor, selector: ({ editor }) => editor.state.selection.$from.parent.attrs })
  const disabled = locked || editor.isActive('image')
  function apply(action: StyleAction) {
    if (disabled) return
    const tr = styleTransaction(editor.state, action)
    if (tr.docChanged) editor.view.dispatch(tr)
  }
  const values = { accent: attrs.accent ?? defaultAccent, color: attrs.color ?? '#262b30',
    line: lineColor(attrs), background: attrs.background ?? '#ffffff' }

  function palette(background: boolean) {
    const key = background ? 'background' : channel
    const label = background ? '背景' : '配色'
    return <ColorPicker disabled={disabled} placement="bottom" disabledAlpha format="hex" value={values[key]}
      onOpenChange={open => { if (open && !background) setChannel('accent') }}
      onChangeComplete={color => apply({ channel: key, value: color.toHexString() })}
      panelRender={panel => <div className="oa-palette">
        {background ? <strong>背景颜色</strong> : <Segmented block size="small" value={channel} onChange={setChannel}
          options={(Object.keys(channels) as Channel[]).map(value => ({ value, label: channels[value] }))} />}
        {panel}
        <Button type="text" size="small" onClick={() => apply({ channel: key, value: null })}>{reset[key]}</Button>
      </div>}>
      <Button size="small" type="text" aria-label={label} disabled={disabled} onMouseDown={e => e.preventDefault()}>
        <span className="oa-color-swatch" style={{ background: background ? values.background : values.accent }} />
        {label}<DownOutlined />
      </Button>
    </ColorPicker>
  }
  return <div className="oa-tool-row oa-presets">
    <div>{(Object.keys(presets) as (keyof typeof presets)[]).map(preset =>
      <Button type="text" size="small" key={preset} aria-label={presets[preset]} aria-pressed={attrs.preset === preset}
        disabled={disabled} onMouseDown={e => e.preventDefault()} onClick={() => apply({ preset })}>
        {icons[preset]}{presets[preset]}
      </Button>)}</div>
    <div>{palette(false)}
      <Dropdown disabled={disabled} trigger={['click']} menu={{
        selectedKeys: [borderKind(attrs)], selectable: true,
        items: Object.entries(borders).map(([key, label]) => ({ key, label })),
        onClick: ({ key }) => apply({ border: key as keyof typeof borders }),
      }}>
        <Button type="text" size="small" aria-label="边框" disabled={disabled} onMouseDown={e => e.preventDefault()}>
          <BorderOutlined />边框<DownOutlined />
        </Button>
      </Dropdown>
      {palette(true)}
    </div>
    <div><Button type="text" size="small" aria-label="恢复正文" disabled={disabled} onMouseDown={e => e.preventDefault()}
      onClick={() => apply({ preset: 'body' })}><RollbackOutlined />恢复正文</Button></div>
  </div>
}
