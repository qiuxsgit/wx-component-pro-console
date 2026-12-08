import { Fragment, type Node } from '@tiptap/pm/model'
import type { AIChange } from '../../lib/officialAi'
import { documentBlocks, type BlockRange } from './aiEditor'

function styleBlock(node: Node, change: AIChange) {
  const { nodes, marks } = node.type.schema
  const children: Node[] = []
  node.forEach(child => children.push(change.bold && child.isText && marks.bold
    ? child.mark(marks.bold.create().addToSet(child.marks)) : child))
  const content = Fragment.fromArray(children)
  if (change.style === 'heading') return nodes.heading.create({ ...node.attrs, level: change.level }, content)
  if (!change.style) return node.copy(content)
  const paragraph = nodes.paragraph.create(node.attrs, content)
  if (change.style === 'blockquote') return nodes.blockquote.create(null, paragraph)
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
