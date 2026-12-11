import { Schema } from '@tiptap/pm/model'
import { expect, it } from 'vitest'
import { formatValue, generalArticleLayout, inlineStyleAllowed } from './articleTypography'

it('preserves supported paragraph and image styling without allowing arbitrary CSS', () => {
  expect(formatValue('fontSize', '16px')).toBe('16px')
  expect(formatValue('lineHeight', '1.75')).toBe('1.75')
  expect(formatValue('color', 'rgb(23, 32, 45)')).toBe('rgb(23, 32, 45)')
  expect(formatValue('width', '80%')).toBe('80%')
  expect(formatValue('width', 'url(example.png)')).toBeNull()
  expect(inlineStyleAllowed('p', 'margin-bottom', '12px')).toBe(true)
  expect(inlineStyleAllowed('p', 'position', 'fixed')).toBe(false)
  expect(inlineStyleAllowed('img', 'line-height', '1.75')).toBe(false)
})

it('applies the general article layout while preserving explicit formatting and image assets', () => {
  const attrs = Object.fromEntries(['fontSize', 'color', 'lineHeight', 'spacing'].map(key => [key, { default: null }]))
  const schema = new Schema({ nodes: {
    doc: { content: 'block+' }, text: {},
    paragraph: { group: 'block', content: 'text*', attrs },
    heading: { group: 'block', content: 'text*', attrs },
    image: { group: 'block', attrs: { draftAsset: { default: null }, width: { default: null } } },
  } })
  const photo = schema.nodes.image.create({ draftAsset: '91', width: '60%' })
  const doc = schema.nodes.doc.create(null, [
    schema.nodes.paragraph.create({ fontSize: '18px' }, schema.text('介绍')), photo,
    schema.nodes.heading.create(null, schema.text('功能')),
  ])
  const layout = generalArticleLayout(doc)
  expect(layout.child(0).attrs).toMatchObject({ fontSize: '18px', lineHeight: '1.75', spacing: '12px' })
  expect(layout.child(1)).toBe(photo)
  expect(layout.child(2).attrs).toMatchObject({ fontSize: '20px', lineHeight: '1.5', spacing: '8px' })
})
