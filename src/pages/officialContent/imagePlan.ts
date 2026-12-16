import type { Node } from '@tiptap/pm/model'
import type { AICompose } from '../../lib/officialAi'
import type { ImageJob, ImagePurpose } from './imageJob'

export interface ImagePlan {
  id: string
  purpose: ImagePurpose
  prompt: string
  job?: ImageJob
  reveal?: boolean
  fromChat?: boolean
  requestID?: string
  submitting?: boolean
  error?: string
  anchor?: { index: number; text: string; src?: string }
}

export function needsIllustration(instruction: string, text: string) {
  if (/纯文字|纯文本|(?:不需要|不要|不用|无需|不必|别|不|免).{0,6}(?:图|插画)/.test(instruction)) return false
  return /配图|插画|插图|示意图|[张幅]图|配一张|图文并茂|加图|生图|画一/.test(instruction) ||
    /如图|下图|图示|第一步.+第二步|示意图|流程图|线路图|结构图/.test(text) ||
    (text.length >= 60 && /场景|景色|山谷|海岸|街道|夕阳|阳光|画面|布局|路线|构造|层次|对比/.test(text))
}

function limited(text: string) {
  // Up to four UTF-8 bytes per code point, 2400 bytes per image request.
  return Array.from(text.trim()).slice(0, 600).join('')
}

export function bodyPlan(doc: Node, index: number, title: string, hint = ''): ImagePlan {
  const { textContent: text, attrs } = doc.child(index)
  const description = hint.trim() || text.trim() || title.trim()
  return { id: crypto.randomUUID(), purpose: 'body', anchor: { index, text, src: attrs.src },
    prompt: description ? limited('公众号正文插画，突出段落内容，无水印。' + description + (title && title !== description ? '\n文章主题：' + title : '')) : '' }
}

// 生图按次提交，只直接匹配完整的单图指令，讨论和复合要求交给对话处理。
export function isDirectImageRequest(text: string) {
  const command = text.replace(/\s+/g, '')
    .replace(/^请?(?:帮我)?(?:给我|为我|给|为|根据)?/, '')
    .replace(/^(?:我的|的|这篇|当前)?(?:文章|正文|全文|这段|这一段)/, '')
    .replace(/^(?:引言|导语|前言)的?后面?/, '')
  return /^(?:配|生成|画|加)(?:[一1]?[张幅个])?(?:合适的|适合的|相关的|水彩|手绘)?(?:配图|插图|图片?|插画)[。！!]?$/.test(command)
}

export function chatImagePlan(doc: Node, index: number, title: string, hint: string, request = '') {
  const afterIntro = /(引言|导语|前言)的?后/.test(request + '\n' + hint)
  if (afterIntro) {
    if (!doc.textContent.trim()) return
    const section = doc.content.content.findIndex(node => ['heading', 'orderedList', 'bulletList'].includes(node.type.name))
    index = section > 0 ? section - 1 : 0
  }
  const direct = isDirectImageRequest(hint)
  const wholeArticle = direct && !afterIntro && /正文|文章|全文/.test(hint)
  const context = wholeArticle ? doc.textBetween(0, doc.content.size, '\n').trim()
    : doc.child(index).textContent.trim() || doc.maybeChild(index - 1)?.textContent.trim()
  if (!context && !title.trim() && direct) return
  const description = [hint.trim(), context].filter(Boolean).join('\n')
  const plan = bodyPlan(doc, index, title, description)
  if (!plan.prompt) return
  return { ...plan, reveal: true, fromChat: true }
}

// The writer counts paragraphs before the formatter groups list items.
export function afterParagraph(doc: Node, paragraph: number | undefined, fraction: number) {
  const blocks: number[] = []
  doc.forEach((node, _, i) => {
    if (node.type.name === 'image') return
    const count = ['bulletList', 'orderedList'].includes(node.type.name) ? node.childCount : 1
    for (let n = 0; n < count; n++) blocks.push(i)
  })
  const index = blocks[(paragraph ?? 0) - 1] ?? blocks[Math.floor(blocks.length * fraction)]
  if (index === undefined) return
  return doc.child(index).type.name === 'heading' && doc.maybeChild(index + 1)?.isTextblock ? index + 1 : index
}

export function composePlans(doc: Node, meta: AICompose, makeCover: boolean, hasBody: boolean) {
  const plans: ImagePlan[] = []
  if (makeCover) plans.push({ id: crypto.randomUUID(), purpose: 'cover',
    prompt: limited('公众号横版封面，主体居中，适合 2.35:1 裁切，无文字无水印。主题：' + meta.title + '。' + meta.digest) })
  if (!hasBody) {
    const after = afterParagraph(doc, meta.image_request?.after_paragraph, 0.5)
    if (after !== undefined) plans.push(bodyPlan(doc, after, meta.title, meta.image_request?.prompt || meta.image_hint))
  }
  return plans
}

export function imageInsertion(doc: Node, plan: ImagePlan) {
  const anchor = plan.anchor
  if (!anchor) return
  const positions: number[] = []
  let original: number | undefined
  doc.forEach((node, offset, index) => {
    if (node.attrs.src !== anchor.src || node.textContent !== anchor.text) return
    positions.push(offset + node.nodeSize)
    if (index === anchor.index) original = offset + node.nodeSize
  })
  return original ?? ((anchor.text || anchor.src) && positions.length === 1 ? positions[0] : undefined)
}
