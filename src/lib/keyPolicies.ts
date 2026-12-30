import { parseTree, type Node, type ParseError } from 'jsonc-parser'
import { api, type ApiPath } from './api'
import { workspacePath } from './model'

export type KeyStatement = { Effect: 'Allow' | 'Deny'; Action: string[] }
export type KeyDocument = { Version: '1'; Statement: KeyStatement[] }
export type KeyBinding = { policy_code: string; appids: string[] }
export type KeyAction = { code: string; name: string; account_types: number[] }
export type KeyPolicy = {
  code: string; name: string; remark: string; version: number; kind: 'system' | 'legacy' | 'custom'; document: KeyDocument
}
export type PolicyCatalog = { items: KeyPolicy[]; actions: KeyAction[] }
export type KeyAccountImpact = {
  appid: string; allowed: string[]; denied_by: Record<string, string[]>; unavailable: string[]
  added: string[]; removed: string[]; restored: string[]
}
export type KeyImpactItem = { id: string; name: string; version: number; accounts: KeyAccountImpact[] }
export type KeyImpact = { preview_version: string; confirmation_required: boolean; keys: KeyImpactItem[] }
export type PolicyKey = KeyImpactItem & {
  access_key: string; bindings: KeyBinding[]; expires_at: string | null; revoked_at: string | null; created_at: string
}

export const policiesPath = (tid: string): ApiPath => `${workspacePath(tid)}/access-key-policies`
export const policyPath = (tid: string, code: string): ApiPath => `${policiesPath(tid)}/${encodeURIComponent(code)}`
export const previewKeys = (tid: string, body: object, signal?: AbortSignal) =>
  api<KeyImpact>(`${workspacePath(tid)}/access-keys/preview`, { method: 'POST', body, signal })

export function searchPolicies(catalog: PolicyCatalog, search: string) {
  const q = search.trim().toLowerCase()
  const labels = new Map(catalog.actions.map(action => [action.code, action.name]))
  const matches = (p: KeyPolicy) => [p.code, p.name, p.remark, ...p.document.Statement.flatMap(s => s.Action.flatMap(code => [code, labels.get(code)]))]
    .some(value => value?.toLowerCase().includes(q))
  const exact = (p: KeyPolicy) => Number(p.code.toLowerCase() === q)
  return catalog.items.filter(matches).sort((a, b) => exact(b) - exact(a))
}

export const serializeDocument = (value: KeyDocument) => JSON.stringify(value, null, 2)
export const serializeBindings = (bindings: KeyBinding[]) => JSON.stringify({ bindings }, null, 2)

export class ScriptError extends Error {
  constructor(text: string, readonly offset: number, reason: string) {
    const lines = text.slice(0, offset).split(/\r\n?|\n/)
    super(`第 ${lines.length} 行，第 ${lines.at(-1)!.length + 1} 列，${reason}`)
  }
}

// 在 JSON 对象合并同名字段前校验语法树，保留原始位置（包括转义后的同名键）。
function readScript(text: string, draft = false) {
  const errors: ParseError[] = []
  const root = parseTree(text, errors, { disallowComments: true, allowTrailingComma: false })
  if (!root || errors.length) throw new ScriptError(text, errors[0]?.offset ?? 0, 'JSON 格式有误')
  function fail(node: Node, reason: string): never {
    throw new ScriptError(text, node.offset, reason)
  }
  function fields(node: Node, ...names: string[]) {
    if (node.type !== 'object') fail(node, '应为 JSON 对象')
    const result: Record<string, Node> = {}
    for (const property of node.children!) {
      const [key, value] = property.children!
      if (!names.includes(key.value)) fail(key, '未知字段 ' + key.value)
      if (result[key.value]) fail(key, '重复字段 ' + key.value)
      result[key.value] = value
    }
    for (const name of names) if (!result[name]) fail(node, '缺少字段 ' + name)
    return result
  }
  function list(node: Node, name: string) {
    if (node.type !== 'array') fail(node, name + ' 应为数组')
    if (!draft && !node.children!.length) fail(node, name + ' 不能为空')
    return node.children!
  }
  function codes(node: Node, name: string, allowed?: ReadonlySet<string>) {
    const seen = new Set<string>()
    for (const item of list(node, name)) {
      const code = item.value
      if (item.type !== 'string' || !code.trim() || allowed && !allowed.has(code)) fail(item, name + ' 不可用，请核对代码和大小写')
      if (seen.has(code)) fail(item, name + ' 重复')
      seen.add(code)
    }
    return [...seen]
  }
  return { root, fields, list, codes, fail }
}

export function parseDocument(text: string, options: { draft?: boolean; actions?: { code: string }[] } = {}): KeyDocument {
  const { root, fields, list, codes, fail } = readScript(text, options.draft)
  const { Version, Statement } = fields(root, 'Version', 'Statement')
  if (Version.value !== '1') fail(Version, 'Version 应为 "1"')
  const allowed = options.actions && new Set(options.actions.map(action => action.code))
  return { Version: '1', Statement: list(Statement, 'Statement').map(node => {
    const { Effect, Action } = fields(node, 'Effect', 'Action')
    if (Effect.value !== 'Allow' && Effect.value !== 'Deny') fail(Effect, 'Effect 应为 Allow 或 Deny')
    return { Effect: Effect.value, Action: codes(Action, '权限代码', allowed) }
  }) }
}

export function parseBindings(text: string, options: { draft?: boolean; scope?: ReadonlyMap<string, ReadonlySet<string>> } = {}): KeyBinding[] {
  const { root, fields, list, codes, fail } = readScript(text, options.draft)
  const { bindings } = fields(root, 'bindings')
  const seen = new Set<string>()
  return list(bindings, 'bindings').map(node => {
    const { policy_code, appids } = fields(node, 'policy_code', 'appids')
    const code = policy_code.value
    if (policy_code.type !== 'string' || !code.trim() || options.scope && !options.scope.has(code)) fail(policy_code, '策略代码不可用，请核对大小写和绑定范围')
    if (seen.has(code)) fail(policy_code, '策略代码重复，请合并账号')
    seen.add(code)
    return { policy_code: code, appids: codes(appids, 'AppID', options.scope?.get(code)) }
  })
}
