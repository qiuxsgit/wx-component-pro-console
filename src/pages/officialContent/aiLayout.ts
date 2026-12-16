import { Fragment, type Node } from '@tiptap/pm/model'
import { Transform } from '@tiptap/pm/transform'
import type { AIBlock, AIChange, AIRequest, AITextStyle } from '../../lib/officialAi'
import { defaultAccent, presets, styleAttrs } from './articlePresets'
import type { ArticleAppearance } from './articleTypography'
import { documentBlocks, type AiTarget, type BlockRange } from './aiEditor'

function appearance(style: AITextStyle) {
  const attrs: ArticleAppearance = {}
  if (style.font_family) attrs.fontFamily = style.font_family
  if (style.font_size) attrs.fontSize = style.font_size + 'px'
  if (style.color) attrs.color = style.color
  if (style.background) attrs.background = style.background
  return attrs
}

function styledText(child: Node, style: AITextStyle, inline: boolean) {
  if (!child.isText) return child
  const { marks } = child.type.schema
  let next = child.marks
  for (const key of ['bold', 'italic', 'underline'] as const) {
    if (style[key] && marks[key]) next = marks[key].create().addToSet(next)
  }
  if (inline && marks.oaTextAppearance) {
    const attrs = appearance(style)
    if (Object.keys(attrs).length) {
      const mark = marks.oaTextAppearance
      next = mark.create({ ...mark.isInSet(next)?.attrs, ...attrs }).addToSet(next)
    }
  }
  return child.mark(next)
}

function styleBlock(node: Node, change: AIChange) {
  const { nodes } = node.type.schema
  const children: Node[] = []
  node.forEach(child => children.push(styledText(child, change, false)))
  let content = Fragment.fromArray(children)
  const text = node.textBetween(0, node.content.size, '', '\uFFFC')
  let end = 0
  for (const highlight of change.highlights ?? []) {
    const from = text.indexOf(highlight.quote)
    if (!highlight.quote || from < end || text.indexOf(highlight.quote, from + 1) >= 0) return
    end = from + highlight.quote.length
    const selected: Node[] = []
    content.cut(from, end).forEach(child => selected.push(styledText(child, highlight, true)))
    content = content.cut(0, from).append(Fragment.fromArray(selected)).append(content.cut(end))
  }
  const attrs = { ...node.attrs }
  const preset = change.style === 'lead' || change.style === 'callout' || change.style === 'blockquote' && 'preset' in attrs
    ? change.style : undefined
  if (preset) Object.assign(attrs, styleAttrs(attrs, { preset, accent: change.accent ?? change.border_color }))
  else if (change.style && attrs.preset) Object.assign(attrs, styleAttrs(attrs, { preset: 'body' }))
  const style = appearance(change)
  if (preset) {
    delete style.fontFamily
    delete style.fontSize
  }
  Object.assign(attrs, style)
  if (change.align) attrs.textAlign = change.align
  if (!preset && change.border) {
    Object.assign(attrs, styleAttrs(attrs, { border: change.border, line: change.border_color ?? change.color ?? '#678481' }))
  } else if (attrs.background && !attrs.padding) attrs.padding = '12px'
  if (change.style === 'heading') return nodes.heading.create({ ...attrs, level: change.level }, content)
  if (!change.style) return node.type.create(attrs, content, node.marks)
  const paragraph = nodes.paragraph.create(attrs, content)
  if (change.style === 'blockquote' && !preset) return nodes.blockquote.create(null, paragraph)
  if (change.style === 'bullet_list' || change.style === 'ordered_list') {
    const type = change.style === 'ordered_list' ? nodes.orderedList : nodes.bulletList
    return type.create(null, nodes.listItem.create(null, paragraph))
  }
  return paragraph
}

export function previewLayout(doc: Node, changes: AIChange[], allowedBlocks: Set<number>) {
  const blocks = documentBlocks(doc)
  const byID = new Map<number, AIChange>()
  for (const change of changes) {
    const source = blocks[change.block]
    if (!allowedBlocks.has(change.block) || byID.has(change.block) || !source ||
        !['paragraph', 'heading'].includes(source.kind) ||
        change.style === 'heading' && (!change.level || change.level < 1 || change.level > 6)) return
    byID.set(change.block, change)
  }
  const groups: { node: Node; sources: number[]; list: boolean }[] = []
  for (const block of blocks) {
    const change = byID.get(block.id)
    const node = change ? styleBlock(block.node, change) : block.node
    if (!node) return
    const list = change?.style === 'bullet_list' || change?.style === 'ordered_list'
    const last = groups.at(-1)
    if (list && last?.list && last.node.type === node.type) {
      last.node = last.node.copy(last.node.content.append(node.content))
      last.sources.push(block.id)
    } else groups.push({ node, sources: [block.id], list })
  }
  const next = doc.copy(Fragment.fromArray(groups.map(group => group.node)))
  const blockRanges = new Map<number, BlockRange>()
  next.forEach((node, from, index) => {
    const group = groups[index]
    if (group.list) node.forEach((item, offset, i) => blockRanges.set(group.sources[i], {
      from: from + 1 + offset, to: from + 1 + offset + item.nodeSize,
    }))
    else blockRanges.set(group.sources[0], { from, to: from + node.nodeSize })
  })
  return { doc: next, blockRanges }
}

const autoDirection = '请为手机阅读设计明确的视觉层次。通读后把引言标为 lead，给小标题统一主色。教程逐步用 highlights 标出最关键的动作或选项，突出读者必须做出的选择。用 callout 提示框突出重要限制或文末行动，时间节点可加下划线。保留普通叙述的留白。'

function accentuate(change: AIChange, node: Node, step: boolean, accent: string): AIChange {
  const next = { ...change }
  if (change.style === 'lead' || change.style === 'blockquote' || change.style === 'callout') {
    next.accent ??= change.border_color ?? accent
  }
  if (change.style === 'heading') {
    next.color ??= node.attrs.color ?? accent
    if (!node.attrs.border && !node.attrs.borderLeft && !node.attrs.borderBottom) next.border ??= 'bottom'
  }
  if (step && !change.highlights?.length) {
    const text = node.textBetween(0, node.content.size, '', '\uFFFC')
    const opening = text.match(/^([^。！？：，；\n\uFFFC]{3,16})[。！？：，；]/)?.[1]
    if (opening && text.indexOf(opening, 1) < 0) next.highlights = [{ quote: opening, bold: true, color: accent }]
  } else if (change.highlights) {
    next.highlights = change.highlights.map(h => {
      if (h.quote.length > 18 || h.background) return h
      if (step) return { bold: true, color: accent, ...h }
      return h.bold && !h.underline ? { background: '#FFF1BE', ...h } : h
    })
  }
  return next
}

// Give the model a paragraph per list item. Keep numbering and nesting in the editor.
export function planArticleLayout(target: AiTarget, request: AIRequest) {
  const { doc, from, to } = target
  const allowed = new Set(target.blocks.map(block => block.id))
  const blocks: AIBlock[] = []
  const sources: { id: number; node: Node; pos?: number }[] = []
  const items: number[] = []
  for (const block of documentBlocks(doc)) {
    if (!allowed.has(block.id)) continue
    if (block.kind === 'orderedList' || block.kind === 'bulletList') {
      block.node.descendants((node, offset) => {
        if (node.type.name !== 'paragraph') return
        const pos = block.from + 1 + offset
        if (from === to || (pos < to && pos + node.nodeSize > from)) {
          items.push(blocks.length)
          sources.push({ id: block.id, node, pos })
          blocks.push({ id: blocks.length, kind: 'paragraph', text: node.textBetween(0, node.content.size, '', '\uFFFC') })
        }
        return false
      })
    } else {
      sources.push(block)
      blocks.push({ id: blocks.length, kind: block.kind, text: block.text })
    }
  }
  const auto = !request.instruction?.trim() && !request.direction?.trim()
  const direction = [auto ? autoDirection : request.direction, items.length &&
    `块 ${items.join('、')} 是已有列表里的步骤或要点。保留结构，只设置文字样式和 highlights。`].filter(Boolean).join('\n')

  function preview(changes: AIChange[]) {
    const byID = new Map(changes.map(change => [change.block, change]))
    if (byID.size !== changes.length || changes.some(change => !sources[change.block])) return
    const accent = changes.find(c => c.style === 'heading')?.color ?? defaultAccent
    const tutorial = items.length > 0 || changes.some(c => c.style === 'ordered_list')
    const tr = new Transform(doc)
    const top: AIChange[] = []
    for (const [index, { id, node, pos }] of sources.entries()) {
      let change = byID.get(index)
      if (!change && auto && changes.length) {
        if (pos !== undefined) change = { block: index }
        else if (tutorial && id === 0 && from === to && node.type.name === 'paragraph' &&
          node.textContent.length >= 20 && !node.attrs.background && !node.attrs.color) {
          change = { block: index, style: 'lead' }
        }
      }
      if (!change) continue
      const step = pos !== undefined || change.style === 'ordered_list' || change.style === 'bullet_list'
      if (auto) change = accentuate(change, node, step, accent)
      if (pos === undefined) top.push({ ...change, block: id })
      else {
        const style = change.style && change.style in presets ? change.style : undefined
        const paragraph = styleBlock(node, { ...change, style })
        if (!paragraph) return
        if (!paragraph.eq(node)) tr.replaceWith(pos, pos + node.nodeSize, paragraph)
      }
    }
    return previewLayout(tr.doc, top, allowed)
  }
  return { request: { ...request, blocks, direction }, preview }
}
