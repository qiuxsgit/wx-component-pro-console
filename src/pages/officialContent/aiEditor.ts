import { closeHistory, isHistoryTransaction } from '@tiptap/pm/history'
import { Fragment, Slice, type Node } from '@tiptap/pm/model'
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import type { AIBlock, AIOperation } from '../../lib/officialAi'

export const aiTransaction = 'oa-ai-edit'
const streamHistory = new PluginKey<boolean>('oa-ai-write-history')
const rewriteHighlight = new PluginKey<DecorationSet>('oa-ai-rewrite-highlight')

export type BlockRange = { from: number; to: number }
export type AiTarget = BlockRange & { doc: Node; after: number; blocks: AIBlock[]; heading?: string; caret?: number }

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

export function aiRewriteHighlightPlugin() {
  return new Plugin<DecorationSet>({
    key: rewriteHighlight,
    state: {
      init: () => DecorationSet.empty,
      apply(tr, previous) {
        const range = tr.getMeta(rewriteHighlight) as BlockRange | null | undefined
        if (range) return DecorationSet.create(tr.doc, [Decoration.inline(range.from, range.to, { class: 'oa-ai-rewrite-target' })])
        return range === null || tr.docChanged ? DecorationSet.empty : previous
      },
    },
    props: { decorations: state => rewriteHighlight.getState(state) },
  })
}

export function highlightAiRewrite(state: EditorState, target?: AiTarget) {
  const range = target?.doc === state.doc && target.from < target.to ? target : null
  return state.tr.setMeta(rewriteHighlight, range)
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

export function rewriteTarget(state: EditorState): AiTarget {
  const target = aiTarget(state, 'selection')
  const { empty, $from } = state.selection
  if (empty && $from.parent.isTextblock) {
    target.from = $from.start()
    target.to = $from.end()
  }
  return target
}

export function selectedAiText({ doc, from, to }: AiTarget) {
  const text = doc.textBetween(from, to, '\n')
  return text.trim() ? text : undefined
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

type AiTextChunk = { text: string; newParagraph: boolean }

export function aiTextChunks(singleParagraph: boolean) {
  let whitespace = ''
  let hasText = false
  return (delta: string) => {
    const chunks: AiTextChunk[] = []
    for (const part of delta.match(/\S+|\s+/gu) ?? []) {
      if (!part.trim()) {
        whitespace += part
        continue
      }
      const newParagraph = hasText && !singleParagraph && /\n[ \t\r]*\n/.test(whitespace)
      const text = (hasText && whitespace && !newParagraph ? ' ' : '') + part
      const last = chunks.at(-1)
      if (last && !newParagraph) last.text += text
      else chunks.push({ text, newParagraph })
      whitespace = ''
      hasText = true
    }
    return chunks
  }
}

export function appendAIText(state: EditorState, target: AiTarget, chunks: AiTextChunk[], cursor: number | undefined, started: number, continuation: boolean) {
  let position = cursor ?? (continuation ? target.from : target.to)
  const firstContinuation = cursor === undefined && continuation
  const tr = firstContinuation ? insertContinuation(state, target, chunks[0].text) : state.tr
  if (firstContinuation) position = tr.selection.from
  for (const chunk of firstContinuation ? chunks.slice(1) : chunks) {
    const $position = tr.doc.resolve(position)
    if (!$position.parent.isTextblock) {
      tr.insert(position, paragraph(state, chunk.text))
      position++
    } else {
      if (chunk.newParagraph) {
        const type = state.schema.nodes.paragraph
        tr.split(position, 1, [{ type, attrs: $position.parent.type === type ? $position.parent.attrs : undefined }])
        position += 2
      }
      tr.insertText(chunk.text, position)
    }
    position += chunk.text.length
  }
  tr.setSelection(TextSelection.near(tr.doc.resolve(position), -1)).scrollIntoView()
  tr.setTime(started).setMeta(aiTransaction, true).setMeta(streamHistory, true).setMeta('preventAutolink', true)
  return { tr: cursor === undefined ? closeHistory(tr) : tr, cursor: position }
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

export function insertCandidate(state: EditorState, target: AiTarget, lines: string[], action: 'replace' | 'below') {
  const nodes = lines.map(text => paragraph(state, text))
  const { from, to, after } = target
  if (action === 'below') return aiEdit(state.tr.insert(after, nodes).scrollIntoView())
  if (lines.length === 1) return aiEdit(state.tr.insertText(lines[0], from, to).scrollIntoView())
  return aiEdit(state.tr.replaceRange(from, to, new Slice(Fragment.fromArray(nodes), 1, 1)).scrollIntoView())
}
