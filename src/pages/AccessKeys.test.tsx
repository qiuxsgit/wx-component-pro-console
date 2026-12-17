import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { AccessKeys } from './AccessKeys'

const key = { name: '商城', id: '9007199254740993', access_key: 'ak_sample', appids: ['wx1', 'wx2'], expires_at: null, revoked_at: null, version: 1 }
vi.mock('../lib/useRequest', () => ({ useRequest: () => [{ status: 'success', data: { items: [
  key, { ...key, id: '2', expires_at: '2020-01-01T00:00:00Z' }, { ...key, id: '3', revoked_at: '2020-02-01T00:00:00Z' },
] } }, vi.fn()] }))

it('列出可用、过期和吊销的密钥，吊销后不可再编辑', () => {
  const page = renderToStaticMarkup(<AccessKeys tid="100" accounts={[]} />)
  for (const label of ['序号', 'ak_sample', 'wx1', 'wx2', '永不过期', '已过期', '已吊销', '创建密钥']) expect(page).toContain(label)
  expect(page.match(/编辑/g)).toHaveLength(2)
  expect(page).not.toContain('Basic')
  expect(page).toContain('HMAC-SHA256')
  expect(page).not.toContain('access_secret')
})
