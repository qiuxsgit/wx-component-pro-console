import { Fragment, type Node } from '@tiptap/pm/model'
import { Extension, Mark } from '@tiptap/react'

const styleNames = {
  fontSize: 'font-size', fontFamily: 'font-family', color: 'color', background: 'background-color',
  border: 'border', borderTop: 'border-block-start', borderLeft: 'border-left', borderBottom: 'border-bottom', padding: 'padding',
  lineHeight: 'line-height', spacing: 'margin-bottom', width: 'width',
} as const

export type FormatKey = keyof typeof styleNames
export type ArticleAppearance = Partial<Record<FormatKey, string | null>>
const textKeys = ['fontSize', 'fontFamily', 'color', 'background'] as const
export const blockKeys = [...textKeys, 'lineHeight', 'spacing', 'border', 'borderTop', 'borderLeft', 'borderBottom', 'padding'] as const

export function generalArticleLayout(node: Node): Node {
  if (node.type.name === 'paragraph' || node.type.name === 'heading') {
    const heading = node.type.name === 'heading'
    const attrs = { ...node.attrs }
    attrs.fontSize ??= heading ? '20px' : '16px'
    attrs.lineHeight ??= heading ? '1.5' : '1.75'
    attrs.spacing ??= heading ? '8px' : '12px'
    return node.type.create(attrs, node.content, node.marks)
  }
  if (!node.childCount) return node
  const children: Node[] = []
  node.forEach(child => children.push(generalArticleLayout(child)))
  return node.copy(Fragment.fromArray(children))
}

export function formatValue(key: FormatKey, value: string) {
  const trimmed = value.trim()
  const valid = key === 'fontSize' ? /^(?:[1-4]\d|50)px$/i.test(trimmed) :
    key === 'fontFamily' ? ['serif', 'sans-serif', 'monospace', 'KaiTi'].includes(trimmed) :
    key === 'padding' ? ['12px', '13px 15px', '12px 12px 11px 38px', '12px 14px'].includes(trimmed) :
    key.startsWith('border') ? /^[1-4]px solid (?:#[0-9a-f]{6}|rgb\([0-9, ]+\))$/i.test(trimmed) :
    key === 'color' || key === 'background' ? /^#[\da-f]{3}(?:[\da-f]{3})?$|^rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\)$/i.test(trimmed) :
    key === 'lineHeight' ? /^(?:[1-3](?:\.\d{1,2})?|[1-8]\dpx)$/i.test(trimmed) :
    key === 'spacing' ? /^(?:\d|[1-4]\d|50)px$/i.test(trimmed) :
    /^(?:\d{1,2}|100)%$/i.test(trimmed)
  return valid ? trimmed : null
}

export function inlineStyleAllowed(tag: string, name: string, value: string) {
  const key = (Object.keys(styleNames) as FormatKey[]).find(candidate => styleNames[candidate] === name)
  if (tag === 'img') return key === 'width' && !!formatValue(key, value)
  if (tag === 'span') return !!key && textKeys.some(item => item === key) && !!formatValue(key, value)
  if (tag === 'p' || /^h[1-6]$/.test(tag)) {
    return name === 'text-align' ? /^(left|center|right|justify)$/.test(value) :
      !!key && key !== 'width' && !!formatValue(key, value)
  }
  return false
}

function styleAttributes(keys: readonly FormatKey[]) {
  return Object.fromEntries(keys.map(key => {
    const property = styleNames[key]
    return [key, {
      default: null,
      parseHTML: (element: HTMLElement) => {
        if ((key === 'borderLeft' || key === 'borderBottom') && element.style.border) return null
        return formatValue(key, element.style.getPropertyValue(property))
      },
      renderHTML: (attributes: ArticleAppearance) => attributes[key] ? { style: `${property}: ${attributes[key]}` } : {},
    }]
  }))
}

export const TextAppearance = Mark.create({
  name: 'oaTextAppearance',
  addAttributes: () => styleAttributes(textKeys),
  parseHTML: () => [{ tag: 'span[style]' }],
  renderHTML: ({ HTMLAttributes }) => ['span', HTMLAttributes, 0],
})

export const BlockAppearance = Extension.create({
  name: 'oaBlockAppearance',
  addGlobalAttributes: () => [
    { types: ['paragraph', 'heading'], attributes: {
      ...styleAttributes(blockKeys),
      preset: {
        default: null,
        parseHTML: el => ['lead', 'blockquote', 'callout'].includes(el.dataset.oaPreset ?? '') ? el.dataset.oaPreset : null,
        renderHTML: attrs => attrs.preset ? { 'data-oa-preset': attrs.preset } : {},
      },
      accent: {
        default: null,
        parseHTML: el => /^#[0-9a-f]{6}$/i.test(el.dataset.oaAccent ?? '') ? el.dataset.oaAccent : null,
        renderHTML: attrs => attrs.accent ? { 'data-oa-accent': attrs.accent } : {},
      },
    } },
    { types: ['image'], attributes: styleAttributes(['width']) },
  ],
})
