import { closeHistory } from '@tiptap/pm/history'
import type { Attrs, Node } from '@tiptap/pm/model'
import type { EditorState, Transaction } from '@tiptap/pm/state'
import { blockKeys, formatValue } from './articleTypography'

export const presets = { lead: '引言', blockquote: '引用', callout: '提示框' }
export const borders = { none: '无边框', left: '左侧线', box: '细边框', top: '顶部强调框', bottom: '底线' }
export const defaultAccent = '#247568'
type Preset = keyof typeof presets
type Border = keyof typeof borders
export type StyleAction = { preset: Preset | 'body'; accent?: string } | { border: Border; line?: string }
  | { font: 'fontSize' | 'fontFamily'; value: string }
  | { channel: 'accent' | 'color' | 'background' | 'line'; value: string | null }

function mix(color: string, base: number, ratio: number) {
  // Browser CSSOM serializes inline hex borders as rgb() when reopening a draft.
  const parts = color.startsWith('#') ? color.slice(1).match(/../g)!.map(pair => parseInt(pair, 16))
    : color.match(/\d+/g)!.map(Number)
  return '#' + parts.map(value => Math.round(value * (1 - ratio) + base * ratio).toString(16).padStart(2, '0')).join('')
}

export function borderKind(attrs: Attrs): Border {
  return attrs.borderTop ? 'top' : attrs.border ? 'box' : attrs.borderLeft ? 'left' : attrs.borderBottom ? 'bottom' : 'none'
}

export function lineColor(attrs: Attrs) {
  return (attrs.borderTop || attrs.border || attrs.borderLeft || attrs.borderBottom)?.split(' solid ')[1] ?? attrs.accent ?? defaultAccent
}

function frame(kind: Border, color: string, lead: boolean) {
  return {
    border: kind === 'top' ? '1px solid ' + mix(color, 255, .55) : kind === 'box' ? '1px solid ' + color : null,
    borderTop: kind === 'top' ? '3px solid ' + color : null,
    borderLeft: kind === 'left' ? (lead ? '4px' : '3px') + ' solid ' + color : null,
    borderBottom: kind === 'bottom' ? '2px solid ' + color : null,
  }
}

function palette(preset: Preset | null, accent: string) {
  const tinted = preset === 'lead' || preset === 'blockquote'
  return { accent, color: tinted ? mix(accent, 15, .42) : preset ? '#262b30' : accent,
    background: tinted ? mix(accent, 255, .925) : null }
}

export function styleAttrs(attrs: Attrs, action: StyleAction): Attrs {
  if ('font' in action) return { [action.font]: action.value }
  const accent = attrs.accent ?? defaultAccent
  if ('preset' in action) {
    const { preset } = action
    if (preset === 'body') return { ...Object.fromEntries(blockKeys.map(k => [k, null])), preset: null, accent: null, textAlign: null }
    const color = action.accent ?? accent
    const lead = preset === 'lead'
    const tip = preset === 'callout'
    return { preset, ...palette(preset, color), ...frame(lead ? 'left' : tip ? 'top' : 'none', color, lead),
      fontFamily: tip ? 'sans-serif' : 'serif', fontSize: lead ? '17px' : tip ? '15px' : '16px',
      lineHeight: tip ? '1.78' : '1.85', spacing: '16px', padding: lead ? '13px 15px' : tip ? '12px 14px' : '12px 12px 11px 38px' }
  }
  const kind = borderKind(attrs)
  const next = { ...attrs }
  if ('border' in action) {
    Object.assign(next, frame(action.border, action.line ?? lineColor(attrs), attrs.preset === 'lead'))
  } else {
    const { channel, value } = action
    if (channel === 'accent') {
      const color = value ?? defaultAccent
      Object.assign(next, palette(attrs.preset, color), frame(kind, color, attrs.preset === 'lead'))
      if (!attrs.preset) {
        next.background = attrs.background ? mix(color, 255, .925) : null
        if (!value) next.color = null
      }
    } else if (channel === 'line') {
      Object.assign(next, frame(!value ? 'none' : kind === 'none' ? 'box' : kind, value ?? accent, attrs.preset === 'lead'))
    } else next[channel] = channel === 'color' && !value && attrs.preset ? palette(attrs.preset, accent).color : value
  }
  if (!next.preset) next.padding = next.background || next.border || next.borderLeft ? '12px' : null
  return next
}

type Block = { node: Node; pos: number }
function paragraphs(state: EditorState) {
  const blocks: Block[] = []
  state.doc.descendants((node, pos) => {
    if (node.type.name === 'paragraph' || node.type.name === 'heading') blocks.push({ node, pos })
    return !node.isTextblock
  })
  return blocks
}

function activeBlocks(state: EditorState) {
  const { from, to } = state.selection
  return paragraphs(state).filter(({ node, pos }) => pos < to && pos + node.nodeSize > from)
}

export function styleTransaction(state: EditorState, action: StyleAction, blocks = activeBlocks(state)) {
  const tr = closeHistory(state.tr)
  for (const { node, pos } of blocks) {
    const type = 'preset' in action ? state.schema.nodes.paragraph : node.type
    const attrs = { ...node.attrs, ...styleAttrs(node.attrs, action) }
    if (!node.hasMarkup(type, attrs, node.marks)) tr.setNodeMarkup(pos, type, attrs)
  }
  return tr
}

const colors: Record<string, string> = {
  蓝: '#2563eb', 绿: '#247568', 红: '#c03636', 黄: '#f5cc54', 橙: '#ed8124', 紫: '#8054bd', 粉: '#e885ac',
  黑: '#000000', 白: '#ffffff', 灰: '#707070', 浅黄: '#fff4cc', 浅蓝: '#e5f0ff', 浅绿: '#e7f6ee', 浅灰: '#f4f5f6', 深蓝: '#153968',
}
const fonts = { 楷体: 'KaiTi', 衬线体: 'serif', 无衬线体: 'sans-serif', 等宽体: 'monospace' }
const borderNames: Record<string, Border> = { 边框: 'box', 细边框: 'box', 左边框: 'left', 左侧线: 'left', 底线: 'bottom', 顶部强调框: 'top' }

function ordinal(value: string) {
  if (/^\d+$/.test(value)) return Number(value)
  const digits = '零一二三四五六七八九'
  const [tens, units] = value.split('十')
  return units === undefined ? digits.indexOf(tens) : (tens ? digits.indexOf(tens) : 1) * 10 + digits.indexOf(units)
}

function underline(state: EditorState, blocks: Block[], sentence: boolean, remove: boolean, explicit: boolean) {
  const tr = closeHistory(state.tr)
  const mark = state.schema.marks.underline
  for (const { node, pos } of blocks) {
    let from = pos + 1
    let to = from + node.content.size
    if (!explicit && !state.selection.empty) {
      from = Math.max(from, state.selection.from)
      to = Math.min(to, state.selection.to)
    } else if (sentence) {
      const text = node.textBetween(0, node.content.size, '', '\uFFFC')
      const offset = state.selection.from - from
      const range = [...text.matchAll(/[^。！？!?\n]+[。！？!?\n]*/g)].find(m => m.index + m[0].length > offset || offset === text.length && m.index + m[0].length === offset)
      if (!range) continue
      from += range.index
      to = from + range[0].length
    }
    if (remove) tr.removeMark(from, to, mark)
    else tr.addMark(from, to, mark.create())
  }
  return tr
}

// Accept both “加浅黄色背景” and “背景改为浅黄色”, but never match just a fragment of a request.
const verb = /^(改成|改为|换成|换为|设置为|设置成|设为|设成|应用|加上|加个|加|使用|添加|调整为|变成|改|换)/
const clear = /^(去掉|删除|取消|移除)/
const scope = /^(第(?:\d+|[一二三四五六七八九]?十[一二三四五六七八九]?|[一二三四五六七八九])段|首段|开头|最后一段|末段|这句话|这一?段落?|当前段落?|选中(?:的文字|的段落|部分)?|引言|引用|提示框)/
const tint = /^(#[\da-f]{6}|[浅深]?[蓝绿红黄橙紫粉黑白灰]色?)的?/i

function namedPreset(name: string) {
  return (Object.keys(presets) as Preset[]).find(key => presets[key] === name)
}

function parseAction(request: string, remove: boolean, target: string): StyleAction | 'underline' | undefined {
  const field = request.match(/^(文字颜色|字体颜色|字体|字号|边框|背景色?|主色|配色)(?=改|换|设|调)/)?.[0] ?? ''
  const value = request.slice(field.length).replace(verb, '')
  const colorName = value.match(tint)?.[1]
  const color = colorName?.startsWith('#') ? colorName : colors[colorName?.replace(/色$/, '') ?? '']
  if (colorName && !color) return
  const item = value.replace(tint, '')
  if ((!field || field === '字体') && Object.hasOwn(fonts, value)) return { font: 'fontFamily', value: fonts[value as keyof typeof fonts] }
  if (field === '字号' && formatValue('fontSize', value)) return { font: 'fontSize', value }
  if (field && (!color || item)) return
  const name = field || item
  const preset = namedPreset(name)
  if (preset) return remove ? { preset: 'body' } : { preset, accent: color }
  if (name === '恢复正文' || name === '正文' && request !== '正文') return { preset: 'body' }
  if (name === '下划线' && !color) return 'underline'
  if (name === '背景' || name === '背景色') return { channel: 'background', value: remove ? null : color ?? '#eef7f5' }
  if (name === '文字颜色' || name === '字体颜色' || name === '字体' && color) {
    if (color || remove) return { channel: 'color', value: remove ? null : color ?? null }
    return
  }
  if (field === '边框' && color) return { channel: 'line', value: color }
  if (Object.hasOwn(borderNames, name)) return { border: remove ? 'none' : borderNames[name], line: color }
  if (color && (name === '配色' || name === '主色' || !name && target)) return { channel: 'accent', value: color }
}

export function styleCommand(state: EditorState, input: string): { tr?: Transaction; message: string } | undefined {
  const text = input.replace(/\s/g, '').replace(/^(?:请)?(?:帮我)?(?:把|将|给|为)?/, '').replace(/[。！!]$/, '').replace(/样式$/, '')
  const body = text.replace(clear, '')
  const target = body.match(scope)?.[0] ?? ''
  const rest = body.slice(target.length).replace(/^的/, '')
  const remove = clear.test(text) || clear.test(rest)
  const existing = namedPreset(target)
  const action = parseAction(existing && !rest ? target : rest.replace(clear, ''), remove, target)
  if (!action || target === '这句话' && action !== 'underline') return

  let blocks = activeBlocks(state)
  const explicit = /^(第|首段|末段|最后一段|开头)/.test(target) || !!existing && (!!rest || remove)
  if (explicit) {
    const all = paragraphs(state).filter(b => b.node.textContent.trim())
    if (existing) blocks = all.filter(b => b.node.attrs.preset === existing)
    else {
      const index = target.startsWith('第') ? ordinal(target.slice(1, -1)) - 1 : ['末段', '最后一段'].includes(target) ? all.length - 1 : 0
      blocks = all[index] ? [all[index]] : []
    }
    if (blocks.length > 1) return { message: '有多个' + target + '，请指定第几段。' }
  }
  if (!blocks.length || target.startsWith('选中') && state.selection.empty) return { message: '找不到目标段落，请先选中正文。' }
  const tr = action === 'underline' ? underline(state, blocks, target === '这句话', remove, explicit) : styleTransaction(state, action, blocks)
  if (!tr.docChanged) return { message: '当前格式无需调整。' }
  if (action === 'underline') return { tr, message: remove ? '已去掉下划线，可撤销。' : '已添加下划线，可撤销。' }
  if ('preset' in action) return { tr, message: action.preset === 'body' ? '已恢复正文，可撤销。' : '已应用' + presets[action.preset] + '样式，可撤销。' }
  const label = 'border' in action ? '边框' : 'font' in action ? '字体' : action.channel === 'background' ? '背景' : '配色'
  return { tr, message: '已调整' + label + '，可撤销。' }
}
