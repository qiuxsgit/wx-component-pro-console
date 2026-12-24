import { Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import Image from '@tiptap/extension-image'
import { history, undo } from '@tiptap/pm/history'
import { afterEach, expect, it, vi } from 'vitest'
import { insertProjectImages, insertSourceImages, writingInstruction } from './writingImages'

const images = ['第一张', '第二张'].map(caption => ({ file: new File(['image'], caption + '.png', { type: 'image/png' }), role: 'body' as const, caption }))
const editor = () => {
  const instance = new Editor({ element: null, extensions: [StarterKit, Image], content: { type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: '原文' }] },
    { type: 'paragraph', content: [{ type: 'text', text: '后文' }] },
  ] } })
  vi.spyOn(instance, 'isDestroyed', 'get').mockReturnValue(false)
  instance.commands.setTextSelection({ from: 1, to: 3 })
  return instance
}
afterEach(() => vi.unstubAllGlobals())

it('keeps the captions in order for writing without leaking original file names', () => {
  const result = writingInstruction('介绍一下', images)
  expect(result).toContain('介绍一下')
  expect(result).toMatch(/第一张[\s\S]*第二张/)
  expect(result).not.toContain('.png')
})

it('inserts the original files after the selected paragraph in one edit without calling AI', async () => {
  const instance = editor()
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({ code: 200, data: { id: '21' } }))
    .mockResolvedValueOnce(Response.json({ code: 200, data: { id: '22' } }))
  vi.stubGlobal('fetch', fetch)
  await insertSourceImages(instance, '/test', true, images)
  expect(fetch.mock.calls.map(call => call[0])).toEqual(['/api/v1/test/draft-assets', '/api/v1/test/draft-assets'])
  expect(fetch.mock.calls[0][1].body.get('file')).toBe(images[0].file)
  expect(instance.state.doc.content.content.map(n => n.attrs.src || n.textContent)).toEqual([
    '原文', '/api/v1/test/draft-assets/21', '/api/v1/test/draft-assets/22', '后文'])
  instance.destroy()
})

it('undoes an immediate image deletion separately from the batch insertion', async () => {
  const instance = editor()
  instance.registerPlugin(history())
  vi.stubGlobal('fetch', async () => Response.json({ code: 200, data: { id: '21' } }))
  const original = instance.state.doc
  await insertSourceImages(instance, '/test', true, images)
  const inserted = instance.state.doc
  instance.commands.setNodeSelection(inserted.firstChild!.nodeSize)
  instance.commands.deleteSelection()
  expect(instance.state.doc.childCount).toBe(3)
  undo(instance.state, instance.view.dispatch)
  expect(instance.state.doc.eq(inserted)).toBe(true)
  undo(instance.state, instance.view.dispatch)
  expect(instance.state.doc.eq(original)).toBe(true)
  instance.destroy()
})

it('uses the WeChat image uploader for legacy drafts', async () => {
  const instance = editor()
  const url = 'https://mmbiz.qpic.cn/sample'
  const fetch = vi.fn().mockResolvedValueOnce(Response.json({ code: 200, data: { url } }))
  vi.stubGlobal('fetch', fetch)
  await insertSourceImages(instance, '/test', false, [images[0]])
  expect(fetch.mock.calls[0][0]).toBe('/api/v1/test/article-images')
  expect(instance.state.doc.child(1).attrs.src).toBe(url)
  instance.destroy()
})

it('keeps a changed article untouched when an upload completes late', async () => {
  const instance = editor()
  vi.stubGlobal('fetch', async () => Response.json({ code: 200, data: { id: '21' } }))
  const inserting = insertSourceImages(instance, '/test', true, [images[0]])
  instance.view.dispatch(instance.state.tr.insertText('更新'))
  await expect(inserting).rejects.toThrow('已修改')
  expect(instance.state.doc.childCount).toBe(2)
  instance.destroy()
})

it('checks the WeChat size limit before uploading any files', async () => {
  const instance = editor()
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  const file = new File([new Uint8Array(1024 * 1024 + 1)], '大图.png', { type: 'image/png' })
  await expect(insertSourceImages(instance, '/test', false, [...images, { ...images[0], file }])).rejects.toThrow('1 MB')
  expect(fetch).not.toHaveBeenCalled()
  instance.destroy()
})

it('does not insert a partial group on an upload error', async () => {
  const instance = editor()
  const original = instance.state.doc
  vi.stubGlobal('fetch', vi.fn()
    .mockResolvedValueOnce(Response.json({ code: 200, data: { id: '23' } }))
    .mockResolvedValueOnce(Response.json({ code: 400, message: '上传失败' })))
  await expect(insertSourceImages(instance, '/test', true, images)).rejects.toThrow('上传失败')
  expect(instance.state.doc).toBe(original)
  instance.destroy()
})

it('用一张附件原位替换配图，保留宽度和相邻文字并可撤销', async () => {
  const instance = editor()
  instance.registerPlugin(history())
  const image = instance.schema.nodes.image.create({ src: '/old', width: '60%', alt: '旧图' })
  instance.view.dispatch(instance.state.tr.insert(0, image))
  const original = instance.state.doc
  vi.stubGlobal('fetch', async () => Response.json({ code: 200, data: { id: '22' } }))
  await insertSourceImages(instance, '/test', true, [images[1]], 0)
  expect(instance.state.doc.childCount).toBe(3)
  expect(instance.state.doc.child(0).attrs).toMatchObject({ src: '/api/v1/test/draft-assets/22', width: '60%', alt: '第二张' })
  expect(instance.state.doc.textContent).toBe(original.textContent)
  undo(instance.state, instance.view.dispatch)
  expect(instance.state.doc.eq(original)).toBe(true)
  instance.destroy()
})

it('替换目标不是图片时不上传附件', async () => {
  const instance = editor()
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  await expect(insertSourceImages(instance, '/test', true, [images[0]], 0)).rejects.toThrow('配图')
  expect(fetch).not.toHaveBeenCalled()
  instance.destroy()
})

it('项目原图按授权子树和版本读取，保留原始字节，按段落插入并可单独撤销', async () => {
  const instance = editor()
  instance.registerPlugin(history())
  const original = instance.state.doc
  const pick = { project_id: '1', node_id: '2', version: 3, after_paragraph: 2 }
  const refs = [{ project_id: '1', node_id: '9' }]
  const node = { id: '2', parent_id: '9', kind: 'image', version: 3, name: '截图.png' }
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    if (url.endsWith('draft-assets')) {
      const file = (init.body as FormData).get('file') as File
      expect(file.type).toBe('image/png')
      expect(Buffer.from(await file.arrayBuffer()).toString('base64')).toBe('iVBORw0KGgo=')
      return Response.json({ code: 200, data: { id: '55' } })
    }
    if (url === 'https://file.example/image') return new Response(Buffer.from('iVBORw0KGgo=', 'base64'), { headers: { 'content-type': 'image/png' } })
    return Response.json({ code: 200, data: url.endsWith('/nodes') ? { items: [node] } : { ...node, image_url: 'https://preview.test/redirect', fetch_url: 'https://file.example/image' } })
  })
  vi.stubGlobal('fetch', fetch)
  await expect(insertProjectImages(instance, '/test', true, '10', [], [pick])).rejects.toThrow()
  await expect(insertProjectImages(instance, '/test', true, '10', refs, [{ ...pick, version: 2 }])).rejects.toThrow()
  expect(fetch.mock.calls.some(([url]) => url.endsWith('draft-assets'))).toBe(false)
  await insertProjectImages(instance, '/test', true, '10', refs, [pick])
  expect(instance.state.doc.child(2).attrs.src).toBe('/api/v1/test/draft-assets/55')
  undo(instance.state, instance.view.dispatch)
  expect(instance.state.doc.eq(original)).toBe(true)
  instance.destroy()
})
