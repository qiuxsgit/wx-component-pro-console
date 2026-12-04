import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { expect, it, vi } from 'vitest'
import { SpaceSelection } from './Spaces'

vi.mock('../lib/useRequest', () => ({
  useRequest: () => [{ status: 'success', data: [] }, () => {}],
}))

it('提供创建和查看邀请两个入口，即使没有待处理邀请', () => {
  const page = renderToStaticMarkup(<MemoryRouter>
    <SpaceSelection account={{ account_id: '1', phone: '13800001234', nickname: '小周', has_password: true }}
      spaces={[{ tenant_id: '2', name: '暂停中的团队', status: 0, role: 'owner' }]}
      onOpen={() => {}} onCreate={() => {}} onCreated={() => {}} onAccepted={() => {}} onLogout={() => {}} />
  </MemoryRouter>)
  expect(page).toContain('创建工作空间')
  expect(page).toContain('查看邀请')
  expect(page).toContain('暂无可用的工作空间')
  expect(page).toContain('请先创建或加入一个工作空间。')
  expect(page).toContain('暂停中的团队')
  expect(page).toContain('已停用')
  expect(page).toContain('小周')
  expect(page).toContain('138****1234')
  expect(page).not.toContain('13800001234')
})
