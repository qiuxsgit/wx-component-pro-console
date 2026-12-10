import type { AIStage } from '../../lib/officialAi'

export const aiStageLabel: Record<AIStage, string> = { write: '写文案', continue: '续写', format: '排版', review: '审稿' }

export type ThinkingLine = { text: string; revision: number; pendingBreak: boolean }
export const emptyThinkingLine: ThinkingLine = { text: '', revision: 0, pendingBreak: false }

export function appendThinkingLine(previous: ThinkingLine | undefined, delta: string): ThinkingLine | undefined {
  if (!previous) return
  let { text, revision, pendingBreak } = previous
  const lines = delta.split(/\r\n?|\n/)
  for (const [index, line] of lines.entries()) {
    if (index > 0) pendingBreak = true
    if (pendingBreak && line.trim()) {
      text = line.trimStart()
      revision++
      pendingBreak = false
    } else if (!pendingBreak) {
      text = text ? text + line : line.trimStart()
    }
  }
  return { text: Array.from(text).slice(-240).join(''), revision, pendingBreak }
}
