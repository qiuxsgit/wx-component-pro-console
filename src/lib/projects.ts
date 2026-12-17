import { api, type ApiPath } from './api'
import { workspacePath, type Role } from './model'

type Versioned = { id: string; version: number }

export interface Project extends Versioned {
  name: string
  icon: string
  description: string
  appids: string[]
  member_ids?: string[]
  creator_id: string
  created_at: string
  updated_at: string
}

export interface ProjectNode extends Versioned {
  parent_id: string
  name: string
  kind: 'dir' | 'text' | 'image'
  updated_at: string
  text?: string
  image?: string
}

export type TokenFields = { name: string; write: boolean; all: boolean; project_ids: string[] }
export interface ProjectToken extends TokenFields, Versioned {
  fingerprint: string
  created_at: string
  revoked_at: string | null
}

export const projectsPath = (tid: string): ApiPath => `${workspacePath(tid)}/projects`
export const nodesPath = (tid: string, pid: string, q?: string): ApiPath =>
  `${projectsPath(tid)}/${pid}/nodes${q ? '?q=' + encodeURIComponent(q) : ''}`
export const tokensPath = (tid: string): ApiPath => `${workspacePath(tid)}/mcp-tokens`

export async function listProjects(tid: string) {
  return (await api<{ items: Project[] }>(projectsPath(tid))).items
}
export async function listNodes(tid: string, pid: string, q?: string) {
  return (await api<{ items: ProjectNode[] }>(nodesPath(tid, pid, q))).items
}
export function readNode(tid: string, pid: string, nid: string) {
  return api<ProjectNode>(`${nodesPath(tid, pid)}/${nid}`)
}

export function projectPath(project: Pick<Project, 'name'>, nodes: ProjectNode[], id?: string) {
  const parts = []
  let current = nodes.find(n => n.id === id)
  while (current) {
    parts.unshift(current.name)
    const parent = current.parent_id
    current = nodes.find(n => n.id === parent)
  }
  return [project.name, ...parts].join('/')
}

export function moveError(nodes: ProjectNode[], node: ProjectNode, parent: string) {
  if (nodes.some(n => n.id !== node.id && n.parent_id === parent && n.name === node.name)) return '目标目录有同名资料，请先重命名。'
  while (parent !== '0') {
    const target = nodes.find(n => n.id === parent)
    if (target?.kind !== 'dir') return '请拖到目录中。'
    if (target.id === node.id) return '无法移动到自身或子目录中。'
    parent = target.parent_id
  }
  return ''
}

export type ProjectFields = Pick<Project, 'name'> & Partial<Pick<Project, 'icon' | 'description' | 'appids' | 'member_ids'>>
export function saveProject(tid: string, role: Role, fields: ProjectFields, project?: Versioned) {
  const path = projectsPath(tid)
  const { name, icon, description, appids, member_ids } = fields
  const body = { name, icon, description, appids: role === 'user' ? undefined : appids,
    member_ids: project ? undefined : member_ids, version: project?.version }
  return api<{ id: string }>(project ? `${path}/${project.id}` : path, { method: project ? 'PUT' : 'POST', body })
}

export function assignMembers(tid: string, project: Versioned, member_ids: string[]) {
  return api(`${projectsPath(tid)}/${project.id}/members`, {
    method: 'PUT', body: { member_ids, version: project.version },
  })
}

export type NodeFields = Omit<ProjectNode, 'id' | 'updated_at' | 'version'> & Partial<Versioned>
export function saveNode(tid: string, pid: string, { id, parent_id, name, kind, version, text, image }: NodeFields) {
  const path = nodesPath(tid, pid)
  return api<Versioned>(id ? `${path}/${id}` : path, {
    method: id ? 'PUT' : 'POST', body: { parent_id, name, kind, version, text, image },
  })
}

export function saveToken(tid: string, { name, write, all, project_ids }: TokenFields, token?: Versioned) {
  const path = tokensPath(tid)
  return api<{ id: string; secret?: string }>(token ? `${path}/${token.id}` : path, {
    method: token ? 'PUT' : 'POST', body: { name: name.trim(), write, all, project_ids: all ? [] : project_ids, version: token?.version },
  })
}

// 文件详情与搜索结果只能按同一版本的目录树定位。
export function matchesTree(nodes: ProjectNode[], items: ProjectNode[]) {
  const versions = new Map(nodes.map(item => [item.id, item.version]))
  return items.every(item => versions.get(item.id) === item.version)
}
