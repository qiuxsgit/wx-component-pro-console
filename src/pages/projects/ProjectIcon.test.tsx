// @vitest-environment jsdom
import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { readProjectFile, saveProject } from '../../lib/projects'
import { IconPicker, ProjectIcon } from './ProjectIcon'

const saved = { id: '9007199254740993', name: '下单前', icon: '', has_icon: true, version: 2 }

afterEach(() => vi.unstubAllGlobals())

it('图标选取、预览和移除均在本地完成，超限时保留原选择', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = vi.fn(() => 'blob:preview')
    static revokeObjectURL = vi.fn()
  })
  function Harness() {
    const [file, setFile] = useState<File | null>()
    return <IconPicker tid="12" value={file} onChange={setFile} />
  }
  const container = document.createElement('div')
  const root = createRoot(container)
  await act(async () => root.render(<Harness />))
  const input = container.querySelector<HTMLInputElement>('input[type=file]')!
  expect(input.accept).toBe('image/jpeg,image/png')
  const select = async (file: File) => {
    Object.defineProperty(input, 'files', { value: [file], configurable: true })
    await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })) })
  }
  await select(new File(['png'], '项目.png', { type: 'image/png' }))
  expect(container.querySelector('img')?.getAttribute('src')).toBe('blob:preview')
  await select(new File([new Uint8Array(512 * 1024 + 1)], '大图.png', { type: 'image/png' }))
  expect(container.querySelector('[role=alert]')?.textContent).toContain('512 KB')
  expect(container.querySelector('img')?.getAttribute('src')).toBe('blob:preview')
  const remove = container.querySelector<HTMLButtonElement>('button[aria-label="移除图标"]')!
  await act(async () => remove.click())
  expect(container.querySelector('img')).toBeNull()
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:preview')
  await act(async () => root.unmount())
})

it('列表和详情按项目和版本读取，未设置时使用名称首字', () => {
  expect(renderToStaticMarkup(<ProjectIcon tid="12" project={saved} />))
    .toContain('/api/v1/tenants/12/projects/9007199254740993/icon?v=2')
  expect(renderToStaticMarkup(<ProjectIcon tid="12" project={{ ...saved, has_icon: false }} />)).toContain('下')
})

it('创建时上传原图，编辑省略表示保留，空字符串表示移除', async () => {
  const bodies: object[] = []
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
    bodies.push(JSON.parse(String(init.body)))
    return Response.json({ code: 200, data: { id: saved.id } })
  }))
  const icon_image = await readProjectFile(new File(['png'], '图标', { type: 'image/png' }), false)
  await saveProject('12', 'owner', { name: saved.name, icon_image })
  await saveProject('12', 'owner', { name: saved.name }, saved)
  await saveProject('12', 'owner', { name: saved.name, icon_image: '' }, saved)
  expect(bodies).toEqual([{ name: saved.name, icon_image: 'cG5n' }, { name: saved.name, version: 2 },
    { name: saved.name, version: 2, icon_image: '' }])
})
