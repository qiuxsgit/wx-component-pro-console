import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { AccessKeys } from './AccessKeys'

const brand = { publicURL: '' }
vi.mock('../ui', async importOriginal => ({ ...await importOriginal<typeof import('../ui')>(), useBrand: () => brand }))

const key = { name: '商城', id: '9007199254740993', access_key: 'ak_sample', appids: ['wx1', 'wx2'], expires_at: null, revoked_at: null, version: 1 }
vi.mock('../lib/useRequest', () => ({ useRequest: () => [{ status: 'success', data: { items: [
  key, { ...key, id: '2', expires_at: '2020-01-01T00:00:00Z' }, { ...key, id: '3', revoked_at: '2020-02-01T00:00:00Z' },
] } }, vi.fn()] }))

it('列出可用、过期和吊销的密钥，吊销后不可再编辑', () => {
  const page = renderToStaticMarkup(<AccessKeys tid="100" accounts={[]} />)
  for (const label of ['page-heading', '序号', 'ak_sample', 'wx1', 'wx2', '永不过期', '已过期', '已吊销', '创建密钥']) expect(page).toContain(label)
  expect(page.match(/编辑/g)).toHaveLength(2)
  expect(page).not.toContain('Basic')
  expect(page).not.toContain('接口文档')
  expect(page).not.toContain('HMAC-SHA256')
  expect(page).not.toContain('access_secret')
})

it('从官网配置读取令牌接口文档地址', () => {
  brand.publicURL = '/configured'
  const page = renderToStaticMarkup(<AccessKeys tid="100" accounts={[]} />)
  expect(page).toContain('接口文档')
  expect(page).toContain('href="/configured/docs/api/authorizer-access-token/"')
  expect(page).toContain('target="_blank"')
  brand.publicURL = ''
})
