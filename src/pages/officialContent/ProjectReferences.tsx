import { Button, Input } from 'antd'
import { useState } from 'react'
import { errorText } from '../../lib/api'
import type { ProjectRef } from '../../lib/officialAi'
import { nodesPath, projectPath, projectsPath, type Project, type ProjectNode } from '../../lib/projects'
import { useRequest } from '../../lib/useRequest'

export type Reference = ProjectRef & { label: string }
type Choice = Reference & { kind: ProjectNode['kind'] | 'project' }

export function mergeRefs(current: Reference[], additions: Reference[]) {
  const result = [...current]
  for (const item of additions) {
    if (!result.some(ref => ref.project_id === item.project_id && ref.node_id === item.node_id)) result.push(item)
  }
  return result
}

export function useReferenceChoices(tid: string, query?: string) {
  const [projects] = useRequest<{ items: Project[] }>(query === undefined ? null : projectsPath(tid))
  const parts = (query ?? '').split('/')
  const keyword = parts.pop()!.toLowerCase()
  const list = projects.status === 'success' ? projects.data.items : []
  const project = list.find(item => item.name === parts[0])
  const [tree] = useRequest<{ items: ProjectNode[] }>(project ? nodesPath(tid, project.id) : null)
  const choices: Choice[] = []
  const result = project ? tree : projects
  if (!parts.length) {
    for (const item of list) {
      if (item.name.toLowerCase().includes(keyword)) choices.push({ project_id: item.id, node_id: '0', label: item.name, kind: 'project' })
    }
  } else if (project && tree.status === 'success') {
    const nodes = tree.data.items
    let parent: string | undefined = '0'
    for (const name of parts.slice(1)) parent = nodes.find(item => item.parent_id === parent && item.kind === 'dir' && item.name === name)?.id
    for (const node of nodes) {
      if (node.parent_id === parent && node.name.toLowerCase().includes(keyword)) {
        choices.push({ project_id: project.id, node_id: node.id, label: projectPath(project, nodes, node.id), kind: node.kind })
      }
    }
  }
  return { choices, status: result.status === 'loading' ? '正在加载…' : result.status === 'error' ? errorText(result.error) : '没有匹配的资料' }
}

const labels = { project: '整个项目', dir: '目录及子目录', text: '文档', image: '图片' }
export function ReferenceChoices({ choices, status, active, onActive, onSelect, onOpen }: ReturnType<typeof useReferenceChoices> & {
  active?: number; onActive?: (index: number) => void; onSelect: (item: Reference) => void; onOpen: (path: string) => void
}) {
  return choices.length ? choices.map(({ kind, ...ref }, i) =>
    <div className="oa-ref-row" key={ref.project_id + '/' + ref.node_id} onMouseDown={e => e.preventDefault()}>
      <button type="button" aria-selected={active === i} role="option" onMouseMove={() => onActive?.(i)} onClick={() => onSelect(ref)}>
        <span>{ref.label.split('/').at(-1)}<small>{labels[kind]}</small></span>
      </button>
      {(kind === 'dir' || kind === 'project') && <button type="button" onClick={() => onOpen(ref.label + '/')}>浏览 /</button>}
    </div>) : <span className="subtle">{status}</span>
}

export function AccessPicker({ tid, selected, onChange }: { tid: string; selected: Reference[]; onChange: (items: Reference[]) => void }) {
  const [query, setQuery] = useState('')
  const choices = useReferenceChoices(tid, query)
  return <>
    <Input value={query} allowClear placeholder="查找项目或浏览目录" onChange={e => setQuery(e.target.value)} />
    <div className="oa-ai-slash-menu oa-access-list" role="listbox" aria-label="可授权资料">
      <ReferenceChoices {...choices} onOpen={setQuery} onSelect={item => onChange(mergeRefs(selected, [item]))} />
    </div>
    {selected.map(item => <div key={item.project_id + '/' + item.node_id}>@{item.label}
      <Button size="small" type="link" onClick={() => onChange(selected.filter(other => other !== item))}>移除</Button></div>)}
  </>
}
