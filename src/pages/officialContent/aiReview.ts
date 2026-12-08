import type { Node } from '@tiptap/pm/model'
import type { Mapping } from '@tiptap/pm/transform'
import type { AIIssue } from '../../lib/officialAi'
import { documentBlocks, type BlockRange } from './aiEditor'

export function bodyRanges(doc: Node) {
  return new Map(documentBlocks(doc).map(({ id, from, to }) => [id, { from, to }]))
}

export function resolveIssue(doc: Node, issue: AIIssue, ranges: Map<number, BlockRange>): BlockRange | undefined {
  const scope = issue.block === undefined ? undefined : ranges.get(issue.block)
  if (!scope || issue.field !== 'body' || scope.from >= scope.to || !issue.quote) return
  let found: BlockRange | undefined
  let ambiguous = false
  doc.nodesBetween(scope.from, scope.to, (node, pos) => {
    if (!node.isTextblock) return
    const text = node.textBetween(0, node.content.size, '', '\uFFFC')
    const first = text.indexOf(issue.quote)
    if (first < 0) return false
    const from = pos + 1 + first
    const to = from + issue.quote.length
    if (from >= scope.from && to <= scope.to) {
      if (found || text.indexOf(issue.quote, first + 1) >= 0) ambiguous = true
      else found = { from, to }
    }
    return false
  })
  return ambiguous ? undefined : found
}

export function mapRanges(ranges: Map<number, BlockRange>, mapping: Mapping) {
  return new Map([...ranges].map(([id, range]) => [id, { from: mapping.map(range.from, -1), to: mapping.map(range.to, 1) }]))
}
