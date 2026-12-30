import { api, ApiError, directImage, directUpload, type UploadForm, type ApiPath } from './api'
import { workspacePath, type Role } from './model'
import type { useRequest } from './useRequest'

export type ProjectsResult = ReturnType<typeof useRequest<{ items: Project[] }>>[0]

type Versioned = { id: string; version: number }

export interface Project extends Versioned {
  name: string
  icon: string
  has_icon?: boolean
  description: string
  appids: string[]
  member_ids?: string[]
  creator_id: string
  created_at: string
  updated_at: string
}

export const profileFields = [
  ['positioning', '产品定位', '为谁解决什么问题，适合哪些场景'],
  ['target_users', '目标用户', '典型用户、需求与痛点'],
  ['core_features', '核心功能', '用户可以完成的任务'],
  ['selling_points', '产品卖点', '有事实依据的差异和优势'],
  ['brand_tone', '品牌调性', '表达风格、称呼和惯用词'],
  ['precautions', '注意事项', '宣传边界、适用条件和易误解的表述'],
] as const

export type ProfileKey = typeof profileFields[number][0]
export type ProjectProfile = Record<ProfileKey, string> & { project_id: string; version: number }

export interface ProjectNode extends Versioned {
  parent_id: string
  name: string
  kind: 'dir' | 'text' | 'image'
  updated_at: string
  text?: string
  image_url?: string
  fetch_url?: string
}

export type TokenFields = { name: string; grants: string[]; appids: string[]; all_appids?: boolean; all: boolean; project_ids: string[] }
export interface ProjectToken extends TokenFields, Versioned {
  fingerprint: string
  created_at: string
  revoked_at: string | null
}

export const projectsPath = (tid: string): ApiPath => `${workspacePath(tid)}/projects`
export const profilePath = (tid: string, pid: string): ApiPath => `${projectsPath(tid)}/${pid}/profile`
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

export async function projectImageBlob(tid: string, pid: string, node: ProjectNode) {
  if (node.fetch_url) {
    try { return await directImage(node.fetch_url) }
    catch { /* The signed URL may have expired while the node was open. */ }
  }
  const latest = await readNode(tid, pid, node.id)
  if (latest.id !== node.id || latest.version !== node.version || !latest.fetch_url) {
    throw new ApiError('图片已变更，请刷新后再下载。', 409)
  }
  return directImage(latest.fetch_url)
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

export function readProjectText(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new ApiError('无法读取文件，请重新选择。', 400))
    reader.readAsText(file)
  })
}

async function upload(path: ApiPath, purpose: 'icon' | 'image', file: File) {
  const form = await api<UploadForm>(`${path}/upload-token`, { method: 'POST',
    body: { purpose, name: file.name, content_type: file.type, size: file.size } })
  const key = await directUpload(form, file)
  const { file_id } = await api<{ file_id: string }>(`${path}/upload-confirm`, {
    method: 'POST', body: { purpose, name: file.name, key, ticket: form.ticket },
  })
  return { file_id, ticket: form.ticket }
}

export type ProjectFields = Pick<Project, 'name'> & Partial<Pick<Project, 'description' | 'appids' | 'member_ids'>> & { iconFile?: File | null }
export async function saveProject(tid: string, role: Role, fields: ProjectFields, project?: Versioned) {
  const path = projectsPath(tid)
  const { name, iconFile, description, appids, member_ids } = fields
  const icon = iconFile ? await upload(project ? `${path}/${project.id}` : path, 'icon', iconFile) : undefined
  const body = { name, icon_storage_id: iconFile === null ? '0' : icon?.file_id, icon_ticket: icon?.ticket, description, appids: role === 'user' ? undefined : appids,
    member_ids: project ? undefined : member_ids, version: project?.version }
  return api<{ id: string }>(project ? `${path}/${project.id}` : path, { method: project ? 'PUT' : 'POST', body })
}

export function assignMembers(tid: string, project: Versioned, member_ids: string[]) {
  return api(`${projectsPath(tid)}/${project.id}/members`, {
    method: 'PUT', body: { member_ids, version: project.version },
  })
}

type DropLocation = { parent_id: string; position?: Versioned & { side: 'before' | 'after' } }

export function dropLocation(target: ProjectNode | undefined, offset: number): DropLocation | null {
  if (!target) return offset === 0 ? { parent_id: '0' } : null
  if (!offset) return target.kind === 'dir' ? { parent_id: target.id } : null
  return { parent_id: target.parent_id, position: { id: target.id, version: target.version, side: offset < 0 ? 'before' : 'after' } }
}

export type NodeFields = Omit<ProjectNode, 'id' | 'updated_at' | 'version' | 'parent_id'> & Partial<Versioned> & DropLocation & { image?: File }
export async function saveNode(tid: string, pid: string, { id, parent_id, name, kind, version, text, image, position }: NodeFields) {
  const path = nodesPath(tid, pid)
  const uploaded = image ? await upload(`${projectsPath(tid)}/${pid}`, 'image', image) : undefined
  return api<Versioned>(id ? `${path}/${id}` : path, {
    method: id ? 'PUT' : 'POST', body: { parent_id, name, kind, version, text, ...uploaded, position },
  })
}

export function needsTokenAccounts(grants: string[]) {
  return grants.some(grant => grant.startsWith('oa.') || grant.startsWith('mp.') || grant.startsWith('account.') || grant.startsWith('key.') || grant === 'project.link')
}

export function needsTokenProjects(grants: string[]) {
  return grants.includes('project.read') || grants.includes('analytics.project_filter')
}

export function saveToken(tid: string, { name, grants, appids, all_appids, all, project_ids }: TokenFields, token?: Versioned) {
  const projects = needsTokenProjects(grants)
  const accounts = needsTokenAccounts(grants)
  const path = tokensPath(tid)
  return api<{ id: string; secret?: string }>(token ? `${path}/${token.id}` : path, {
    method: token ? 'PUT' : 'POST', body: {
      name: name.trim(), grants, appids: accounts && !all_appids ? appids : [], all_appids: accounts && !!all_appids,
      all: projects && all, project_ids: projects && !all ? project_ids : [], version: token?.version,
    },
  })
}

// 文件详情与搜索结果只能按同一版本的目录树定位。
export function matchesTree(nodes: ProjectNode[], items: ProjectNode[]) {
  const versions = new Map(nodes.map(item => [item.id, item.version]))
  return items.every(item => versions.get(item.id) === item.version)
}
