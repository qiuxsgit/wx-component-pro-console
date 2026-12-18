import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { expect, it } from 'vitest'
import { AccountNavigation } from './AccountNavigation'
import type { WeChatAccount } from './lib/model'

function account(appid: string, extra: Partial<WeChatAccount> = {}): WeChatAccount {
  return { appid, account_type: 2, nick_name: appid, head_img: '', auth_status: 1, ...extra }
}

function render(accounts: WeChatAccount[], appid?: string) {
  return renderToStaticMarkup(<MemoryRouter>
    <AccountNavigation tid="100" accounts={accounts} appid={appid} />
  </MemoryRouter>)
}

it('每行展示对应的账号头像，缺少头像时显示名称首字', () => {
  const page = render([
    account('mp', { head_img: '/mp.png' }),
    account('oa', { account_type: 1, head_img: '/oa.png' }),
    account('other', { nick_name: '映她' }),
  ])
  const links = page.split('</a>')
  for (const id of ['mp', 'oa']) {
    expect(links.find(link => link.includes(`data-appid="${id}"`))).toContain(`src="/${id}.png"`)
  }
  expect(links.find(link => link.includes('data-appid="other"'))).toContain('>映<')
})

it('每组最多显示三条并保留当前账号', () => {
  const page = render([
    ...['mp-a', 'mp-b', 'mp-c', 'mp-d'].map(id => account(id)),
    ...['sa-a', 'sa-b', 'sa-c', 'sa-d', 'sa-e'].map(id => account(id, { account_type: 1, service_type: 2 })),
    account('oa-a', { account_type: 1, service_type: 1 }),
  ], 'mp-d')
  expect(page).toContain('查看更多（1）')
  expect(page).toContain('查看更多（2）')
  expect(page).toContain('aria-current="location"')
  expect(page).toContain('href="/tenants/100/authorizers/mp-d"')
  for (const id of ['mp-a', 'mp-b', 'oa-a', 'sa-a', 'sa-b', 'sa-c']) expect(page).toContain(`/authorizers/${id}`)
  for (const id of ['mp-c', 'sa-d', 'sa-e']) expect(page).not.toContain(`/authorizers/${id}`)
})

it('缺少 service_type 的账号仍可访问，并保留完整名称和授权状态', () => {
  const name = '名称很长的公众号类示例账号'
  const page = render([account('wx-legacy', { account_type: 1, nick_name: name, auth_status: 0 })])
  expect(page).toContain('公众号类')
  expect(page).toContain(`title="${name} · wx-legacy"`)
  expect(page).toContain('需重新授权')
  expect(page).toContain('href="/tenants/100/authorizers/wx-legacy"')
  expect(page).not.toContain('查看更多')
})

it('可按类型折叠，只有同名的账号常驻 AppID', () => {
  const page = render([account('wx1', { nick_name: '一' }), account('wx2', { nick_name: '一' }), account('wx3')])
  expect(page).toContain('aria-expanded="true"')
  expect(page.match(/class="account-nav-appid"/g)).toHaveLength(2)
  expect(page).toContain('title="wx3 · wx3"')
})
