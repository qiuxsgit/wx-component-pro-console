import { Node } from '@tiptap/react'
import { closeHistory } from '@tiptap/pm/history'
import type { DOMOutputSpec } from '@tiptap/pm/model'
import { NodeSelection, TextSelection, type EditorState } from '@tiptap/pm/state'
import type { ApiPath } from '../../lib/api'
import { cardSelector, cardView, readCard, type ArticleCard } from '../../lib/articleCards'

export function cardHTML(card: ArticleCard): DOMOutputSpec {
  if (card.kind === 'profile') return ['mp-common-profile', {
    'data-pluginname': 'mpprofile', 'data-id': card.biz, 'data-nickname': card.name,
    'data-headimg': card.avatar, 'data-signature': card.signature, 'data-alias': card.alias,
    'data-service_type': card.service, 'data-verify_status': card.verified,
    'data-from': card.from, 'data-is_biz_ban': card.banned,
  }]
  const link = { 'data-miniprogram-appid': card.appid, 'data-miniprogram-path': card.path }
  if (card.kind === 'compact') return ['a', { ...link, href: card.href ?? '' },
    card.avatar ? ['img', { src: card.avatar }] : ['span', Array.from(card.name)[0]],
    ['strong', card.name], ['span', card.signature!]]
  const target = { ...link, 'data-oa-name': card.name, 'data-oa-avatar': card.avatar }
  const asset = card.asset ? { 'data-draft-asset': card.asset } : undefined
  if (card.kind === 'mini') return ['mp-miniprogram', { ...target, 'data-miniprogram-title': card.title,
    ...(asset ?? { 'data-miniprogram-imageurl': card.image }) }]
  return ['a', { ...target, href: card.href ?? '' }, card.kind === 'image' ? ['img', asset ?? { src: card.image }] : card.title!]
}

function cardNode(inline: boolean) {
  return Node.create<{ path?: ApiPath }>({
    name: inline ? 'articleLink' : 'articleCard',
    group: inline ? 'inline' : 'block', inline, atom: true,
    addAttributes: () => ({ card: { default: null, rendered: false } }),
    parseHTML: () => [...(inline ? [] : [{
      tag: 'p', priority: 1101, getAttrs: (element: HTMLElement) => {
        const child = element.firstElementChild
        if (element.childNodes.length !== 1 || !child?.matches(cardSelector)) return false
        const card = readCard(child)
        return card && card.kind !== 'text' ? { card } : false
      },
    }]), { tag: cardSelector, priority: 1100, getAttrs: element => {
      const card = readCard(element)
      return card && (card.kind === 'text') === inline ? { card } : false
    } }],
    renderHTML: ({ node }) => cardHTML(node.attrs.card),
    addNodeView() {
      return ({ node }) => ({ dom: cardView(node.attrs.card, this.options.path) })
    },
  })
}

export const articleCardNodes = [cardNode(false), cardNode(true)]

export function canInsertCard({ selection, doc }: EditorState, profile: boolean) {
  if (selection.empty) return !selection.$from.parent.type.spec.code
  if (selection instanceof NodeSelection) {
    const { node } = selection
    return node.attrs.card ? (node.attrs.card.kind === 'profile') === profile : !profile && node.type.name === 'image'
  }
  if (profile || !selection.$from.sameParent(selection.$to) || selection.$from.parent.type.spec.code) return false
  const slice = doc.slice(selection.from, selection.to)
  return slice.content.content.every(node => node.isText)
}

export function putCard(state: EditorState, card: ArticleCard) {
  const node = state.schema.node(card.kind === 'text' ? 'articleLink' : 'articleCard', { card })
  const tr = state.tr.replaceSelectionWith(node, false)
  if (node.isBlock && tr.doc.lastChild === node) {
    tr.insert(tr.doc.content.size, state.schema.node('paragraph'))
    tr.setSelection(TextSelection.atEnd(tr.doc))
  }
  return closeHistory(tr).scrollIntoView()
}
