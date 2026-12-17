import { runOfficialChat, type AICreditProgress, type ChatRequest, type ChatResult } from '../../lib/officialAi'
import { ApiError, type ApiPath } from '../../lib/api'

export type { ChatRequest, ChatResult, ChatSkill } from '../../lib/officialAi'

function clipHistory(request: ChatRequest) {
  const { title = '', instruction, selection = '', blocks = [], history } = request
  let remaining = 32768 - [...title].length - [...instruction].length - [...selection].length
  remaining -= [...request.settings?.digest ?? ''].length + [...request.settings?.content_source_url ?? ''].length
  if (request.assistant) remaining -= [...JSON.stringify([null, null, request.assistant])].length
  for (const block of blocks) remaining -= [...block.text].length
  if (remaining < 0) throw new ApiError('本轮内容超过 32,768 字符，请缩小范围后重试。', 400)
  let start = history.length
  while (start > 0) {
    const turn = history[start - 1]
    remaining -= [...turn.user].length + [...turn.reply].length
    if (remaining < 0) break
    start--
  }
  return history.slice(start)
}

export async function runChat(path: ApiPath, request: ChatRequest, signal: AbortSignal,
  onCredit: (credit: AICreditProgress) => void, onSend?: (sent: ChatRequest) => void, onMaterial?: (name: string) => void): Promise<ChatResult> {
  const sent = request.assistant?.task_id ? request : { ...request, history: clipHistory(request) }
  onSend?.(sent)
  let result: ChatResult | undefined
  let billing: AICreditProgress | undefined
  await runOfficialChat(path, sent, signal, event => {
    if (event.type === 'credit_estimate' || event.type === 'credit_result') {
      onCredit(event.credit)
      if (event.type === 'credit_result') {
        if (billing) throw new ApiError('重复收到对话结算结果，请核对点数流水。', 502)
        billing = event.credit
      }
    } else if (event.type === 'material') {
      onMaterial?.(event.text)
    } else if (event.type === 'questions' || event.type === 'reply' || event.type === 'clarify' || event.type === 'action' || event.type === 'settings' || event.type === 'image_edit' || event.type === 'delete_text') {
      if (result || (event.type === 'action' && !request.skills.includes(event.skill)) ||
        (event.type === 'delete_text' && !request.can_delete_text) ||
        (event.type === 'image_edit' && event.mode === 'replace' && !request.can_replace_image) ||
        (event.type === 'settings' && (!request.settings || event.cover_prompt && (!request.platform || !request.skills.includes('image'))))) {
        throw new ApiError('对话结果无效，请重试。', 502)
      }
      result = event
    }
  })
  signal.throwIfAborted()
  if (!result) throw new ApiError('未收到对话结果，请重试。', 502)
  if (!billing || (billing.enabled ? billing.status !== 'settled' || billing.points === null : billing.status !== 'disabled')) {
    throw new ApiError('对话点数结算异常，请核对点数流水。', 502)
  }
  return result
}

export function totalPoints(...credits: (AICreditProgress | undefined)[]): string | undefined {
  let total: bigint | undefined
  for (const credit of credits) {
    if (credit?.status === 'settled' && credit.points !== null) total = (total ?? 0n) + BigInt(credit.points)
  }
  return total?.toString()
}
