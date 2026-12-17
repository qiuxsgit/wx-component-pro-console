import { getSchema } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import Image from '@tiptap/extension-image'
import { expect, it } from 'vitest'
import { bodyPlan, chatImagePlan, composePlans, imageInsertion, isDirectImageRequest, needsIllustration } from './imagePlan'

const schema = getSchema([StarterKit, Image])
const doc = (...lines: string[]) => schema.node('doc', {}, lines.map(line => schema.node('paragraph', {}, line ? [schema.text(line)] : [])))
const article = doc('清晨', '在码头散步', '回到旅馆')
const meta = { title: '河边', digest: '周末', image_hint: '桥下的小船', image_request: { prompt: '老码头的清晨', after_paragraph: 2 } }

it.each(['给我的正文配一张合适的图', '帮我给这篇文章配张图。', '给正文引言后面配一个图', '请为这段配一幅插画', '给这一段配幅水彩插画', '配图'])(
  '明确要求单张配图时无需对话 Agent：%s', text => {
    expect(isDirectImageRequest(text)).toBe(true)
  })

it.each(['给我的正文配一张合适的图吗？', '不要配图', '我配图', '正文配图有什么建议', '配图前先问我', '给正文配两张图', '帮我改稿并配图', '给正文配一张图，先确认风格', '用原图配图'])(
  '没有明确要求立即生成一张图时不直接生图：%s', text => {
    expect(isDirectImageRequest(text)).toBe(false)
  })

it('给正文配图会参考文章内容，空白稿先追问', () => {
  const request = '给我的正文配一张合适的图'
  const plan = chatImagePlan(article, 2, '河边', request)
  expect(plan?.prompt).toContain('在码头散步')
  expect(plan?.anchor?.index).toBe(2)
  expect(chatImagePlan(doc(''), 0, '', request)).toBeUndefined()
})

it('聊天要求引言后配图时定位到正文列表前，使用引言内容生成', () => {
  const intro = doc('先从注册开始', '选择个人主体')
  const steps = schema.node('orderedList', {}, [schema.node('listItem', {}, [article.firstChild!])])
  const body = schema.node('doc', {}, [...intro.content.content, steps, article.lastChild!])
  const plan = chatImagePlan(body, 3, '开账号', '给正文引言后面配一个图')
  expect(plan).toMatchObject({ anchor: { index: 1 }, reveal: true, fromChat: true })
  expect(plan?.prompt).toContain('选择个人主体')
  expect(imageInsertion(body, plan!)).toBe(intro.content.size)
})

it('快速配图留空时用发送时的段落，缺少画面信息时先追问', () => {
  expect(chatImagePlan(article, 1, '', '')?.prompt).toContain('在码头散步')
  expect(chatImagePlan(doc(''), 0, '', '')).toBeUndefined()
  expect(chatImagePlan(doc(''), 0, '', '配一张图')).toBeUndefined()
  expect(chatImagePlan(doc(''), 0, '', '给正文引言后面配一个图')).toBeUndefined()
  expect(chatImagePlan(doc(''), 0, '', '水彩小船')?.prompt).toContain('水彩小船')
  expect(bodyPlan(article, 1, '河边').fromChat).toBeUndefined()
})

it('光标选中已有图片时，新配图仍有正文占位位置', () => {
  const body = schema.node('doc', {}, [article.firstChild!, schema.node('image', { src: '1' }), article.lastChild!])
  const plan = chatImagePlan(body, 1, '码头', '再画一艘小船')
  expect(imageInsertion(body, plan!)).toBe(body.child(0).nodeSize + body.child(1).nodeSize)
})

it('plans the missing images and honors the requested paragraph', () => {
  const plans = composePlans(article, meta, true, false)
  expect(plans.map(plan => plan.purpose)).toEqual(['cover', 'body'])
  expect(plans[1].prompt).toBe('老码头的清晨\n河边')
  expect(plans[0].prompt).toBe('河边\n周末')
  expect(plans[1].anchor?.text).toBe('在码头散步')
  expect(composePlans(article, meta, false, true)).toEqual([])
  expect(composePlans(article, { ...meta, image_request: undefined }, false, false)[0].prompt).toContain('桥下的小船')
})

it('matches the original paragraph after edits above it and never guesses after deletion', () => {
  const plan = bodyPlan(article, 1, '河边')
  const next = doc('新增', '清晨', '在码头散步', '回到旅馆')
  expect(imageInsertion(next, plan)).toBe(next.content.size - next.lastChild!.nodeSize)
  expect(imageInsertion(doc('清晨','回到旅馆'), plan)).toBeUndefined()
  expect(imageInsertion(doc('在码头散步','新增','在码头散步'), plan)).toBeUndefined()
})

it('keeps prompt bytes bounded and skips unnecessary continuation pictures', () => {
  expect(new TextEncoder().encode(bodyPlan(doc('花'.repeat(3000)), 0, '标题', '图'.repeat(2000)).prompt).length).toBeLessThanOrEqual(2400)
  expect(needsIllustration('接着写', '谢谢大家，我们下期再见。')).toBe(false)
  expect(needsIllustration('配一张插画', '河边趣事')).toBe(true)
  expect(needsIllustration('不要配图', '第一步，先打开页面。第二步，点击保存。')).toBe(false)
  expect(needsIllustration('继续写', '第一步，先打开页面。第二步，点击保存。')).toBe(true)
})
