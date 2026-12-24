// @vitest-environment jsdom
import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { saveProject } from '../../lib/projects'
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

it('图标直传保留 64 位回执，表单只提交确认后的文件 ID 和票据', async () => {
  const bodies: object[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    if (url === 'https://upload.example/') {
      expect(init.credentials).toBe('omit')
      expect((init.body as FormData).get('policy')).toBe('abc')
      return new Response('{"code":0,"data":{"val":9007199254740993}}')
    }
    const body = JSON.parse(String(init.body))
    if (url.endsWith('/upload-token')) return Response.json({ code: 200, data: {
      provider: 'gfs', url: 'https://upload.example/', fields: { policy: 'abc' }, ticket: 'ticket',
    } })
    if (url.endsWith('/upload-confirm')) {
      expect(body.key).toBe(saved.id)
      return Response.json({ code: 200, data: { file_id: '77' } })
    }
    bodies.push(body)
    return Response.json({ code: 200, data: { id: saved.id } })
  }))
  await saveProject('12', 'owner', { name: saved.name, iconFile: new File(['png'], '图标.png', { type: 'image/png' }) })
  await saveProject('12', 'owner', { name: saved.name }, saved)
  await saveProject('12', 'owner', { name: saved.name, iconFile: null }, saved)
  expect(bodies).toEqual([{ name: saved.name, icon_storage_id: '77', icon_ticket: 'ticket' }, { name: saved.name, version: 2 },
    { name: saved.name, version: 2, icon_storage_id: '0' }])
})
