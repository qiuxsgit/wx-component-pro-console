import { closeHistory, isHistoryTransaction } from '@tiptap/pm/history'
import { Fragment, Slice, type Node } from '@tiptap/pm/model'
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state'
import type { AIBlock, AIOperation } from '../../lib/officialAi'

export const aiTransaction = 'oa-ai-edit'
const streamHistory = new PluginKey<boolean>('oa-ai-write-history')

export type BlockRange = { from: number; to: number }
export type AiTarget = BlockRange & { doc: Node; after: number; blocks: AIBlock[]; heading?: string }

export function aiHistoryPlugin() {
  return new Plugin<boolean>({
    key: streamHistory,
    state: {
      init: () => false,
      apply: (tr, active) => tr.getMeta(streamHistory) ?? (active && (!tr.docChanged || !!tr.getMeta(aiTransaction))),
    },
    filterTransaction(tr, state) {
      if (streamHistory.getState(state) && tr.docChanged && !tr.getMeta(aiTransaction) && !isHistoryTransaction(tr)) closeHistory(tr)
      return true
    },
  })
}

const blockKinds = new Set(['paragraph', 'heading', 'blockquote', 'bulletList', 'orderedList', 'codeBlock'])

export function documentBlocks(doc: Node) {
  const blocks: (AIBlock & BlockRange & { node: Node })[] = []
  doc.forEach((node, offset, id) => blocks.push({
    id, node, kind: blockKinds.has(node.type.name) ? node.type.name : 'other',
    text: node.textBetween(0, node.content.size, '\n'), from: offset, to: offset + node.nodeSize,
  }))
  return blocks
}

export function publicBlocks(blocks: AIBlock[]): AIBlock[] {
  return blocks.map(({ id, kind, text }) => ({ id, kind, text }))
}

export function aiTarget(state: EditorState, scope: 'selection' | 'all' = 'all'): AiTarget {
  const { from, to, $to } = state.selection
  const blocks = documentBlocks(state.doc)
  return { doc: state.doc, from, to, after: $to.depth ? $to.after(1) : to,
    blocks: publicBlocks(scope === 'selection' && from !== to ? blocks.filter(block => block.from < to && block.to > from) : blocks) }
}

export function retryAiTarget(state: EditorState, previous: AiTarget, operation: AIOperation) {
  if (state.doc === previous.doc && operation !== 'draft') return previous
  if ((operation === 'write' || operation === 'format') && previous.from !== previous.to) return
  return aiTarget(state)
}

export function continuationTarget(doc: Node, blockIndex: number): AiTarget {
  const all = documentBlocks(doc)
  const active = all[blockIndex]
  const blank = active.node.type.name === 'paragraph' && active.node.content.size === 0
  const preceding = all.slice(0, blockIndex + (blank ? 0 : 1))
  const lastText = [...preceding].reverse().find(block => block.text.trim())
  return { doc, from: blank ? active.from : active.to, to: active.to, after: active.to,
    blocks: publicBlocks(preceding), heading: lastText?.kind === 'heading' ? lastText.text : undefined }
}

function paragraph(state: EditorState, text: string) {
  return state.schema.nodes.paragraph.create(null, state.schema.text(text))
}

export function aiEdit(tr: Transaction) {
  return closeHistory(tr.setMeta(aiTransaction, true).setMeta(streamHistory, true))
}

export function appendAIParagraph(state: EditorState, text: string, index: number, started: number) {
  const end = state.doc.content.size
  const tr = state.tr.replaceWith(index === 0 ? 0 : end, end, paragraph(state, text))
    .setTime(started).setMeta(aiTransaction, true).setMeta(streamHistory, true)
  return index === 0 ? closeHistory(tr) : tr
}

export function stopAIHistory(state: EditorState) {
  return streamHistory.getState(state) ? closeHistory(state.tr.setMeta(streamHistory, false)) : undefined
}

export function insertContinuation(state: EditorState, target: AiTarget, text: string) {
  const node = paragraph(state, text)
  const tr = state.tr.replaceWith(target.from, target.to, node)
  tr.setSelection(TextSelection.near(tr.doc.resolve(target.from + node.nodeSize - 1), -1))
  return aiEdit(tr.scrollIntoView())
}

export function insertCandidate(state: EditorState, target: AiTarget, lines: string[], action: 'insert' | 'replace' | 'below') {
  const nodes = lines.map(text => paragraph(state, text))
  const { from, to, after } = target
  if (action === 'below') return aiEdit(state.tr.insert(after, nodes).scrollIntoView())
  if (lines.length === 1) return aiEdit(state.tr.insertText(lines[0], from, action === 'replace' ? to : from).scrollIntoView())
  return aiEdit(state.tr.replaceRange(from, action === 'replace' ? to : from, new Slice(Fragment.fromArray(nodes), 1, 1)).scrollIntoView())
}
