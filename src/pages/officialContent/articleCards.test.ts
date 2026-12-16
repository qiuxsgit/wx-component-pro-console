import { expect, it } from 'vitest'
import { getSchema } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { history, undo } from '@tiptap/pm/history'
import { EditorState, TextSelection } from '@tiptap/pm/state'
import { profileID, validPage, type ArticleCard } from '../../lib/articleCards'
import { articleCardNodes, canInsertCard, cardHTML, putCard } from './ArticleCardNode'
import { editCommand } from './chatEditing'
import { previewLayout } from './aiLayout'

it('reads a profile id only from a WeChat link or an explicit identifier', () => {
  expect(profileID('https://mp.weixin.qq.com/s?__biz=MzEyMw%3D%3D&mid=3')).toBe('MzEyMw==')
  expect(profileID('MzEyMw==')).toBe('MzEyMw==')
  for (const value of ['gh_123', 'wx0189abcd0189abcd', 'https://bad.test/s?__biz=MzEyMw==', 'https://mp.weixin.qq.com/s/short']) {
    expect(profileID(value)).toBe('')
  }
  expect(validPage('pages/a?from=oa&name=示例')).toBe(true)
  expect(validPage('https://bad.test')).toBe(false)
  expect(validPage('//bad.test')).toBe(false)
})

it('keeps platform references and full path, without embedding preview URLs or inactive fields', () => {
  const card: ArticleCard = { kind: 'mini', name: '下单前', appid: 'wx0189abcd0189abcd', path: 'pages/a?from=oa&item=1',
    title: '记账', asset: '9007199254740993', image: 'blob:preview' }
  const attrs = { 'data-miniprogram-appid': card.appid, 'data-miniprogram-path': card.path, 'data-oa-name': card.name }
  const avatar = 'https://wx.qlogo.cn/mmopen/avatar'
  expect(cardHTML({ ...card, avatar })).toMatchObject(['mp-miniprogram', { 'data-oa-avatar': avatar }])
  expect(cardHTML({ ...card, kind: 'text', href: 'https://mp.weixin.qq.com/' })).toMatchObject(['a', { href: 'https://mp.weixin.qq.com/' }, '记账'])
  expect(cardHTML(card)).toEqual(['mp-miniprogram', { ...attrs, 'data-miniprogram-title': '记账', 'data-draft-asset': card.asset }])
  expect(cardHTML({ ...card, kind: 'image' })).toEqual(['a', { ...attrs, href: '' }, ['img', { 'data-draft-asset': card.asset }]])
  expect(cardHTML({ ...card, kind: 'text' })).toEqual(['a', { ...attrs, href: '' }, '记账'])
  expect(cardHTML({ kind: 'profile', name: '工作室', biz: 'MzEyMw==' })).toMatchObject(['mp-common-profile',
    { 'data-pluginname': 'mpprofile', 'data-id': 'MzEyMw==', 'data-nickname': '工作室' }])
})

it('inserts a compact block with only the avatar, name and introduction even after switching from a cover card', () => {
  const card: ArticleCard = { kind: 'compact', name: '下单前', appid: 'wx0189abcd0189abcd', path: 'pages/a?from=oa&item=1',
    avatar: 'https://wx.qlogo.cn/mmopen/avatar', signature: '先记一笔，再想想。', title: '旧标题', asset: '123' }
  const link = { 'data-miniprogram-appid': card.appid, 'data-miniprogram-path': card.path, href: '' }
  expect(cardHTML(card)).toEqual(['a', link, ['img', { src: card.avatar }], ['strong', card.name], ['span', card.signature]])
  expect(cardHTML({ ...card, avatar: undefined })).toEqual(['a', link, ['span', '下'], ['strong', card.name], ['span', card.signature]])
  const state = EditorState.create({ schema: getSchema([StarterKit, ...articleCardNodes]) })
  expect(putCard(state, card).doc.firstChild?.type.name).toBe('articleCard')
})

it('leaves an editable paragraph after inserting a final block card', () => {
  const schema = getSchema([StarterKit, ...articleCardNodes])
  const state = EditorState.create({ schema })
  const tr = putCard(state, { kind: 'profile', name: '工作室', biz: 'MzEyMw==' })
  expect(tr.doc.firstChild?.type.name).toBe('articleCard')
  expect(tr.doc.lastChild?.type.name).toBe('paragraph')
  expect(tr.selection.$from.parent.type.name).toBe('paragraph')
})

it('replaces just the selected text, preserves it during layout and undo, and stops destructive rewrites', () => {
  const schema = getSchema([StarterKit, ...articleCardNodes])
  const doc = schema.node('doc', null, [schema.node('paragraph', null, schema.text('前记账后'))])
  let state = EditorState.create({ doc, selection: TextSelection.create(doc, 2, 4), plugins: [history()] })
  const card: ArticleCard = { kind: 'text', name: '示例', appid: 'wx0189abcd0189abcd', path: 'pages/index', title: '记账' }
  expect(canInsertCard(state, false)).toBe(true)
  expect(canInsertCard(state, true)).toBe(false)
  state = state.apply(putCard(state, card))
  expect(state.doc.firstChild?.child(1).attrs.card).toEqual(card)
  expect(state.doc.textContent).toBe('前后')
  const layout = previewLayout(state.doc, [{ block: 0, style: 'heading', level: 2 }], new Set([0]))
  expect(layout?.doc.firstChild?.child(1).attrs.card).toEqual(card)
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 1, 4)))
  expect(canInsertCard(state, false)).toBe(false)
  expect(() => editCommand(state, 'rewrite', '', '')).toThrow(/小程序|卡片/)
  expect(undo(state, tr => { state = state.apply(tr) })).toBe(true)
  expect(state.doc.eq(doc)).toBe(true)
})

it('does not replace multiple paragraphs with a card', () => {
  const schema = getSchema([StarterKit, ...articleCardNodes])
  const paragraph = schema.node('paragraph', null, schema.text('开销'))
  const doc = schema.node('doc', null, [paragraph, paragraph])
  const state = EditorState.create({ doc, selection: TextSelection.create(doc, 1, 7) })
  expect(canInsertCard(state, false)).toBe(false)
  expect(canInsertCard(state, true)).toBe(false)
})
