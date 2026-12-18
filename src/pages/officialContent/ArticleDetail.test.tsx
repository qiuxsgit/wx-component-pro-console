// @vitest-environment jsdom
import { DOMSerializer } from '@tiptap/pm/model'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { previewArticle } from '../../lib/articleCards'
import { cardHTML } from './ArticleCardNode'
import { ArticleDetail } from './ArticleDetail'

const account = { appid: 'wx1', nick_name: '测试公众号', head_img: '/avatar.png', account_type: 1, auth_status: 1 }
const articles = [
  { title: '第一篇', content: '<p>首段</p>', need_open_comment: 1, show_cover_pic: 1, thumb_media_id: 'cover' },
  { title: '第二篇', need_open_comment: 0 },
]
let view: ReturnType<typeof createRoot>

afterEach(async () => {
  await act(async () => view.unmount())
  vi.unstubAllGlobals()
})

async function openDetail(kind: '草稿' | '历史图文', image = account.head_img, content = articles[0].content) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const computedStyle = window.getComputedStyle
  vi.stubGlobal('getComputedStyle', (element: Element) => computedStyle(element))
  view = createRoot(document.createElement('div'))
  await act(async () => view.render(<ArticleDetail kind={kind} account={{ ...account, head_img: image }}
    path="/content" item={{ articles: [{ ...articles[0], content }, articles[1]] }} onClose={vi.fn()} />))
}

const preview = () => document.querySelector('[aria-label="手机预览"]')!

const target = 'data-miniprogram-appid="wx0189abcd0189abcd" data-miniprogram-path="pages/a?a=2&amp;b=1"'

it('编辑器导出的原文和微信改写后的同一张小卡片使用相同的预览结构', async () => {
  const original = cardHTML({ kind: 'compact', appid: 'wx0189abcd0189abcd', path: 'pages/a?a=2&b=1',
    name: '下单前', signature: '聊天记账' })
  const editor = DOMSerializer.renderSpec(document, original).dom as HTMLElement
  const expected = previewArticle(editor.outerHTML)
  expect(expected).toContain('oa-embed-compact')
  const returned = `<a ${target} class="weapp"><span>下</span><b><span>下单前</span></b><span><span>聊天记账</span></span></a>`
  await openDetail('草稿', account.head_img, `<span>${returned}</span>`)
  expect(preview().querySelector('.oa-embed-compact')?.outerHTML).toBe(expected)
})

it('微信回读的小卡片显示头像、名称和简介，点击仅弹出微信跳转提示', async () => {
  const body = `<a ${target} class="weapp" data-miniprogram-nickname="下单前" data-miniprogram-title="下单前" style="display:block;">
    <img data-src="https://wx.qlogo.cn/mmopen/avatar?wx_lazy=1" data-type="png"><b><span>下单前</span></b><span style="color:#777;">聊天记账</span>
  </a><a href="https://example.org/">普通链接</a>`
  await openDetail('草稿', account.head_img, body)
  const card = preview().querySelector('.oa-embed-compact')
  expect(card?.textContent).toBe('下单前聊天记账')
  expect(card?.querySelector('img')?.src).toBe('https://wx.qlogo.cn/mmopen/avatar?wx_lazy=1')
  expect(preview().querySelectorAll('a')).toHaveLength(1)
  expect(preview().querySelector('a')?.textContent).toBe('普通链接')
  await act(async () => card!.querySelector('img')!.click())
  expect(document.body.textContent).toContain('仅能在微信中跳转')
})

it('原始小卡片与小程序文字可点击，缺少有效目标的卡片不生成跳转入口', async () => {
  await openDetail('草稿', account.head_img, `<a ${target}><span>下</span><strong>下单前</strong><span>聊天记账</span></a>
    <a ${target}>立即记账</a><a data-miniprogram-appid="bad">无效卡片</a>`)
  expect(preview().querySelectorAll('button.oa-embed')).toHaveLength(2)
  expect(preview().querySelector('.oa-embed-text')?.textContent).toBe('立即记账')
  expect(preview().textContent).toContain('微信嵌入内容')
})

it('微信上下栏独立于正文，切篇回到顶部并更新留言入口', async () => {
  await openDetail('草稿')
  const phone = preview()
  expect(phone.parentElement?.querySelector(':scope > .oa-detail-meta')).toBeTruthy()
  expect(phone.querySelector('header + article + footer')).toBeTruthy()
  expect(phone.querySelector('footer img')?.getAttribute('src')).toBe('/avatar.png')
  expect(phone.querySelector('footer')?.textContent).toBe('测试公众号赞分享推荐留言')
  const article = phone.querySelector('article')!
  expect(article.textContent).toContain('首段')
  article.scrollTop = 120
  await act(async () => document.querySelectorAll<HTMLButtonElement>('.oa-article-select')[1].click())
  expect(preview().querySelector('article')?.scrollTop).toBe(0)
  expect(preview().querySelector('h2')?.textContent).toBe('第二篇')
  expect(preview().querySelector('footer')?.textContent).toBe('测试公众号赞分享推荐')
})

it('草稿保留封面缩略图，正文不插入封面或展示旧开关', async () => {
  await openDetail('草稿')
  expect(document.querySelector('.oa-article-thumb img')).toBeTruthy()
  expect(preview().querySelector('article img')).toBeNull()
  expect(document.body.textContent).not.toContain('正文显示封面')
})

it('历史图文保留正文封面，无头像时显示账号首字', async () => {
  await openDetail('历史图文', '')
  expect(preview().querySelector('.oa-phone-cover')).toBeTruthy()
  expect(preview().querySelector('footer b')?.textContent).toBe('测')
})
