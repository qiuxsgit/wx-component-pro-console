import { PlusOutlined } from '@ant-design/icons'
import { Avatar, Button, Space } from 'antd'
import { useRef, useState } from 'react'
import { projectsPath, type Project } from '../../lib/projects'
import { useObjectURL } from '../officialContent/CoverCrop'
import './projects.css'

type IconProject = Pick<Project, 'id' | 'name' | 'icon' | 'has_icon' | 'version'>

function iconURL(tid: string, project: IconProject) {
  return `/api/v1${projectsPath(tid)}/${project.id}/icon?v=${project.version}`
}

export function ProjectIcon({ tid, project, size = 32 }: { tid: string; project: IconProject; size?: number }) {
  return <Avatar shape="square" size={size} className="project-avatar"
    src={project.has_icon ? iconURL(tid, project) : undefined}>
    {project.icon || Array.from(project.name)[0]}
  </Avatar>
}

export function IconPicker({ tid, project, value, onChange, disabled }: {
  tid: string; project?: IconProject; value?: File | null; onChange: (file: File | null) => void; disabled?: boolean
}) {
  const input = useRef<HTMLInputElement>(null)
  const [error, setError] = useState('')
  const local = useObjectURL(value ?? undefined)
  const existing = value === undefined ? project : undefined
  const src = local ?? (existing?.has_icon ? iconURL(tid, existing) : undefined)
  const legacy = existing?.icon
  const hasIcon = !!(value || src || legacy)
  const label = hasIcon ? '更换图标' : '上传图标'

  return <>
    <input hidden ref={input} type="file" accept="image/jpeg,image/png" aria-label="选择项目图标" disabled={disabled}
      onChange={event => {
        const file = event.target.files?.[0]
        event.target.value = ''
        if (!file) return
        if (!['image/jpeg', 'image/png'].includes(file.type) || !file.size || file.size > 512 * 1024) {
          setError('请选择不超过 512 KB 的 JPG 或 PNG 图片。')
          return
        }
        setError('')
        onChange(file)
      }} />
    <Space size={12}>
      <Button className="project-icon-picker" type="dashed" aria-label="选择项目图标图片" disabled={disabled}
        onClick={() => input.current?.click()}>
        {src ? <img src={src} alt="项目图标预览" /> : legacy || <PlusOutlined />}
      </Button>
      <div>
        <Space>
          <Button size="small" disabled={disabled} onClick={() => input.current?.click()}>{label}</Button>
          {hasIcon && <Button type="link" size="small" danger aria-label="移除图标" disabled={disabled}
            onClick={() => { setError(''); onChange(null) }}>移除</Button>}
        </Space>
        {error ? <div role="alert" className="project-icon-error">{error}</div> :
          <div className="subtle">建议使用正方形 JPG 或 PNG 图片，不超过 512 KB</div>}
      </div>
    </Space>
  </>
}
