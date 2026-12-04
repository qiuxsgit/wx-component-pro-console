import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { Profile } from './Profile'

it('在同一页显示账号资料和危险操作', () => {
  const page = renderToStaticMarkup(<Profile account={{ account_id: '9007199254740993', phone: '13800138026', nickname: '林舟', has_password: true }}
    onNicknameChange={() => {}} onReauthenticate={() => {}} />)
  expect(page).toContain('aria-label="账号与安全"')
  expect(page).not.toContain('<h1')
  for (const text of ['个人信息', '账号信息', '安全', '林舟', '13800138026', '138****8026', '已设置', '修改密码', '变更手机号']) {
    expect(page).toContain(text)
  }
  expect(page.match(/ant-btn-dangerous/g)).toHaveLength(2)
})

it('未设置密码或昵称时显示可用操作', () => {
  const page = renderToStaticMarkup(<Profile account={{ account_id: '1', phone: '13800138026', has_password: false }}
    onNicknameChange={() => {}} onReauthenticate={() => {}} />)
  expect(page).toContain('设置密码')
  expect(page).not.toContain('修改密码')
  expect(page).toContain('未设置')
})
