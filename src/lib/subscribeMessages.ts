import { api, type ApiPath } from './api'

export type MessageList<T> = { items: T[]; total: number }
export type Category = { id: number; name: string }
export type PublicTemplate = { tid: string; title: string; type: number; category_id: number }
export type Keyword = { kid: number; name: string; rule: string; example: string }
export type MessageTemplate = {
  template_id: string; title: string; type: number; content: string; example: string; enums?: Record<string, string[]>
}

// 仅使用微信返回的完整字段，不从关键词名或示例推测编码。
export function parseTemplateFields(content: string) {
  const fields: { label: string; key: string }[] = []
  for (const line of content.split(/\r?\n/)) {
    if (!line.trim()) continue
    const match = /^([^{}]*?)\s*\{\{([a-zA-Z][a-zA-Z0-9_]*)\.DATA\}\}\s*$/.exec(line)
    if (!match || fields.some(field => field.key === match[2])) return []
    fields.push({ label: match[1].trim().replace(/[:：]$/, '').trim() || match[2], key: match[2] })
  }
  return fields
}

export function postSubscription<T>(path: ApiPath, body: object) {
  return api<T>(path, { method: 'POST', redirect: 'error', body, headers: { 'X-Workspace-Request': '1' } })
}

export function exampleRows(example: string, labels: string[]): string[] {
  const values = new Map<string, string>()
  for (const line of example.split(/\r?\n/)) {
    const split = line.search(/[:：]/)
    if (split < 1) continue
    const name = line.slice(0, split).trim()
    values.set(name, values.has(name) ? '' : line.slice(split + 1).trim())
  }
  return labels.map(label => labels.indexOf(label) === labels.lastIndexOf(label) ? values.get(label) || '—' : '—')
}
