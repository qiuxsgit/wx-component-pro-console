import { afterEach, expect, it, vi } from 'vitest'
import { getSchema } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import Image from '@tiptap/extension-image'
import { buildBrief, illustrate, pendingImages, placeImages, type SourceImage } from './guidedCompose'
import { breakLines } from './articleArt'

afterEach(() => vi.unstubAllGlobals())

it('只将本轮新增图片放入消息，修改说明后原图仍可用于后续成稿', () => {
  const first: SourceImage = { file: new File(['a'], 'image.png'), caption: '', role: 'body' }
  const next = { ...first, file: new File(['b'], 'image.png') }
  const images = [{ ...first, caption: '记账' }, next]
  const history = [{ images: [first] }, { images: [] }]
  expect(pendingImages(images, history)).toEqual([next])
  expect(pendingImages(images, [...history, { images: [next] }])).toEqual([])
  expect(JSON.parse(buildBrief([], '', images, true).instruction!).素材).toEqual([
    { 用途: '正文', 说明: '记账' }, { 用途: '正文', 说明: '' },
  ])
})

it('retains the conversation and labels but never gives asset IDs to the writer', () => {
  const images = [{ caption: '三笔账', role: 'body', id: '999' }, { role: 'end', caption: '小程序码' }] as SourceImage[]
  const result = buildBrief([{ answer: '写下单前', question: '怎么用？' }], '输入午饭 26', images, false)
  expect(result.instruction).toContain('写下单前')
  expect(result.instruction).toContain('怎么用？')
  expect(result.instruction).toContain('输入午饭 26')
  expect(result.instruction).toContain('三笔账')
  expect(JSON.parse(result.instruction!)).not.toHaveProperty('要求')
  expect(result.instruction).not.toContain('999')
  expect(result.guided).toBe('ask')
  expect(buildBrief([], '写一篇随笔', [], true).guided).toBe('write')
})

it('keeps follow-up questions in chat beyond two rounds unless the writer explicitly requests a draft', () => {
  const turns = [{ answer: '写正文', question: '主题是什么？' }, { answer: '测试', question: '具体写哪些要点？' }]
  expect(buildBrief(turns, '还在整理', [], false).guided).toBe('ask')
  expect(buildBrief(turns, '', [], true).guided).toBe('write')
})

it('inserts at original paragraph numbers after list grouping and keeps end images last', () => {
  const schema = getSchema([StarterKit, Image])
  const p = (text: string) => schema.node('paragraph', {}, [schema.text(text)])
  const list = schema.node('bulletList', {}, ['a','b'].map(text => schema.node('listItem', {}, [p(text)])))
  const doc = schema.node('doc', {}, [p('开头'), list, p('结尾')])
  const result = placeImages(doc, '/test', [{ id: '81', role: 'end' }, { id: '82', role: 'body' }, { id: '83', role: 'body' }], [3,1])
  expect(result.content.content.map(n => n.attrs.src || n.textContent)).toEqual([
    '开头','/api/v1/test/draft-assets/83','ab','/api/v1/test/draft-assets/82','结尾','/api/v1/test/draft-assets/81',
  ])
})

it('uses safe fallback positions for missing or invalid suggestions', () => {
  const schema = getSchema([StarterKit, Image])
  const doc = schema.node('doc', {}, [schema.node('paragraph', {}, [schema.text('示例')])])
  const result = placeImages(doc, '/test', [{ id: '30', role: 'body' }], [99])
  expect(result.lastChild?.attrs.src).toBe('/api/v1/test/draft-assets/30')
})

it('fits all title characters on a provided background', () => {
  const title = '午饭26，咖啡12，地铁4。发一句，记三笔📒'
  const lines = breakLines(title, 8, line => Array.from(line).length)
  expect(lines.join('')).toBe(title)
  expect(lines.every(line => Array.from(line).length <= 8)).toBe(true)
})

it('keeps Chinese words and punctuation together on the cover', () => {
  const title = '午饭26，咖啡12，地铁4。发一句，记三笔'
  const lines = breakLines(title, 6, line => Array.from(line).length)
  expect(lines.join('')).toBe(title)
  expect(lines.some(line => line.includes('咖啡'))).toBe(true)
  expect(lines.some(line => /^[。？！、，]/.test(line))).toBe(false)
})

it('leaves missing photos for image generation instead of creating template assets', async () => {
  const schema = getSchema([StarterKit, Image])
  const doc = schema.node('doc', {}, [schema.node('paragraph', {}, [schema.text('正文')])])
  const result = await illustrate(doc, '/test', [], { title: '标题', digest: '', image_hint: '' }, '标题', new AbortController().signal)
  expect(result.doc.eq(doc)).toBe(true)
  expect(result.cover).toBeUndefined()
  expect(result.warning).toBe('')
})

it('avoids one-character final lines on multi-line covers', () => {
  const lines = breakLines('午饭26，咖啡12，地铁4。发一句，记三笔', 5, line => line.length)
  expect(lines.at(-1)!.length).toBeGreaterThan(1)
})

it('uploads original photos, keeps placement after an earlier failure and reports it', async () => {
  const schema = getSchema([StarterKit, Image])
  const doc = schema.node('doc', {}, ['开头', '步骤', '体验'].map(t => schema.node('paragraph', {}, [schema.text(t)])))
  const names: string[] = []
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    expect(url).toBe('/api/v1/test/draft-assets')
    const file = (init.body as FormData).get('file') as File
    names.push(file.name)
    if (names.length === 1) return Response.json({ code: 500, message: '上传失败' }, { status: 500 })
    return Response.json({ code: 200, data: { id: String(names.length) } })
  })
  const images: SourceImage[] = ['a.png', 'b.png', 'code.png'].map((name,i) => ({
    file: new File([name], name, { type: 'image/png' }), role: i === 2 ? 'end' : 'body', caption: '',
  }))
  const result = await illustrate(doc, '/test', images, {
    title: '示例', digest: '', image_hint: '', image_positions: [2,1],
  }, '', new AbortController().signal)
  expect(names).toEqual(['a.png', 'b.png', 'code.png'])
  expect(result.warning).toContain('a.png')
  expect(result.doc.content.content.map(n => n.attrs.src || n.textContent)).toEqual([
    '开头','/api/v1/test/draft-assets/2','步骤','体验','/api/v1/test/draft-assets/3',
  ])
  expect(result.cover).toBeUndefined()
})
