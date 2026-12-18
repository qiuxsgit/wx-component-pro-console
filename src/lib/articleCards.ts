import type { ApiPath } from './api'
import { draftAssetURL, safeExternalURL, sanitizedArticle, wechatImage } from './officialContent'

export interface ArticleCard {
  kind: 'mini' | 'compact' | 'image' | 'text' | 'profile'
  name: string
  appid?: string
  path?: string
  title?: string
  image?: string
  asset?: string
  biz?: string
  avatar?: string
  signature?: string
  alias?: string
  service?: string
  verified?: string
  from?: string
  banned?: string
  href?: string
}

export function profileID(value: string) {
  let id = value.trim()
  if (/^https?:/i.test(id)) {
    try {
      const url = new URL(id)
      if (url.hostname !== 'mp.weixin.qq.com') return ''
      id = url.searchParams.get('__biz') ?? ''
    } catch { return '' }
  }
  return /^[a-zA-Z0-9+/]{4,64}={0,2}$/.test(id) && !/^wx[\da-z]{16}$/i.test(id) ? id : ''
}

export const validPage = (value: string) => !value.startsWith('//') && /^\/?[\w./-]+(?:\?[^\s#]*)?$/.test(value)
export const validAppID = (value: string) => /^wx[\da-zA-Z]{16}$/.test(value)
export function cardAvatar(value?: string) {
  const url = safeExternalURL(value)
  if (!url) return
  const parsed = new URL(url)
  if (!parsed.username && !parsed.password && (parsed.hostname === 'wx.qlogo.cn' || wechatImage(url))) return url
}
export const cardSelector = 'mp-common-profile,mp-miniprogram,a[data-miniprogram-appid],a[data-miniprogram-path]'

export function readCard(el: Element): ArticleCard | undefined {
  const get = (key: string) => el.getAttribute('data-' + key) || ''
  if (el.localName === 'mp-common-profile') {
    if (!profileID(get('id')) || !get('nickname') || el.childNodes.length) return
    return { kind: 'profile', name: get('nickname'), biz: get('id'), avatar: cardAvatar(get('headimg')),
      signature: get('signature') || undefined, alias: get('alias') || undefined, service: get('service_type') || undefined,
      verified: get('verify_status') || undefined, from: get('from') || undefined, banned: get('is_biz_ban') || undefined }
  }
  const appid = get('miniprogram-appid'), path = get('miniprogram-path')
  if (!validAppID(appid) || !validPage(path)) return
  const href = el.getAttribute('href') || ''
  if (href && !safeExternalURL(href)) return
  const target = { appid, path, href, name: get('oa-name') || get('miniprogram-nickname') || appid, avatar: cardAvatar(get('oa-avatar')) }
  const mini = el.localName === 'mp-miniprogram'
  if (!mini && el.childNodes.length === 3 && el.children.length === 3) {
    const [icon, label, intro] = el.children
    const name = label.textContent, signature = intro.textContent
    if (!label.matches('strong') || !intro.matches('span') || !name?.trim() || !signature?.trim() ||
      label.children.length || intro.children.length) return
    const avatar = cardAvatar(icon.getAttribute('data-src') || icon.getAttribute('src') || '')
    if (icon.matches('img') ? !avatar || icon.hasAttribute('data-draft-asset') :
      !icon.matches('span') || icon.children.length || icon.textContent !== Array.from(name)[0]) return
    return { kind: 'compact', appid, path, href, name, signature, avatar }
  }
  if (mini ? el.childNodes.length !== 0 : el.childNodes.length !== 1) return
  if (!mini && el.firstChild?.nodeType === 3 && el.textContent?.trim()) return { ...target, kind: 'text', title: el.textContent }
  const img = mini ? el : el.querySelector(':scope > img')
  if (!img || (mini && !get('miniprogram-title').trim())) return
  const asset = img.getAttribute('data-draft-asset') || undefined
  const image = mini ? wechatImage(get('miniprogram-imageurl')) :
    wechatImage(img.getAttribute('data-src') ?? '') || wechatImage(img.getAttribute('src') ?? '')
  if (asset ? !/^[1-9]\d*$/.test(asset) : !image) return
  return { ...target, kind: mini ? 'mini' : 'image', title: get('miniprogram-title'), asset, image }
}

// Only the reading preview has a button. Editor nodes keep their own selection behavior.
export function cardView(card: ArticleCard, path?: ApiPath, interactive = false) {
  const outer = document.createElement(interactive ? 'button' : card.kind === 'text' ? 'span' : 'div')
  if (interactive) {
    outer.setAttribute('type', 'button')
    if (card.kind === 'image') outer.setAttribute('aria-label', card.name)
  }
  outer.className = 'oa-embed oa-embed-' + card.kind
  const add = (tag: string, text: string) => {
    const child = document.createElement(tag)
    child.textContent = text
    outer.append(child)
    return child
  }
  const photo = (src: string) => {
    const img = document.createElement('img')
    img.referrerPolicy = 'no-referrer'
    img.alt = ''
    img.src = src
    outer.append(img)
  }
  const avatar = cardAvatar(card.avatar)
  if (card.kind === 'mini' || card.kind === 'profile' || card.kind === 'compact') {
    if (avatar) photo(avatar)
    else add('i', Array.from(card.name)[0] || '微')
    add('span', card.name)
  }
  if (card.kind === 'profile' || card.kind === 'compact') {
    if (card.signature) add('small', card.signature)
    if (card.kind === 'profile') add('div', '公众号')
  } else {
    if (card.kind !== 'image') add('b', card.title ?? '')
    const src = path && card.asset ? draftAssetURL(path, card.asset) : card.image
    if (src && card.kind !== 'text') photo(src)
    if (card.kind === 'mini') add('div', '小程序')
  }
  return outer
}

// 微信回读会把小卡片名称改成 <b><span>…</span></b>。只整理预览副本，保存仍按原结构校验。
function normalizePreviewLink(el: Element) {
  for (const node of Array.from(el.childNodes)) {
    if (node.nodeType === Node.TEXT_NODE && !node.textContent?.trim()) node.remove()
  }
  el.querySelectorAll(':scope > :is(b, strong, span) span').forEach(span => span.replaceWith(...span.childNodes))
  const label = el.querySelector(':scope > b')
  if (label) {
    const name = document.createElement('strong')
    name.append(...label.childNodes)
    label.replaceWith(name)
  }
}

export function previewArticle(body = '', path?: ApiPath) {
  const wrap = document.createElement('div')
  wrap.innerHTML = sanitizedArticle(body, path)
  wrap.querySelectorAll(cardSelector).forEach(el => {
    if (el.matches('a')) normalizePreviewLink(el)
    const card = readCard(el)
    if (card) el.replaceWith(cardView(card, path, true))
    else el.replaceWith(document.createTextNode('【微信嵌入内容，请在微信中查看】'))
  })
  return wrap.innerHTML
}
