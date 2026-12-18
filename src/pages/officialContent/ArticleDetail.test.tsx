// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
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

async function openDetail(kind: '草稿' | '历史图文', image = account.head_img) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const computedStyle = window.getComputedStyle
  vi.stubGlobal('getComputedStyle', (element: Element) => computedStyle(element))
  view = createRoot(document.createElement('div'))
  await act(async () => view.render(<ArticleDetail kind={kind} account={{ ...account, head_img: image }}
    path="/content" item={{ articles }} onClose={vi.fn()} />))
}

const preview = () => document.querySelector('[aria-label="手机预览"]')!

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
