import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { AccountIdentity } from './ui'

const account = { account_id: '1', phone: '13800001234', has_password: true }

it('在头像中保留完整的首字符，并显示昵称和脱敏手机号', () => {
  const markup = renderToStaticMarkup(<AccountIdentity account={{ ...account, nickname: ' 🐼小周 ' }} />)

  expect(markup).toContain('ant-avatar')
  expect(markup).toContain('>🐼</span>')
  expect(markup).toContain('>🐼小周</strong>')
  expect(markup).toContain('138****1234')
  expect(markup).not.toContain(account.phone)
})

it('空白昵称时使用通用头像和单行脱敏手机号', () => {
  const markup = renderToStaticMarkup(<AccountIdentity account={{ ...account, nickname: '   ' }} />)

  expect(markup).toContain('ant-avatar-icon')
  expect(markup).toContain('anticon-user')
  expect(markup).toContain('138****1234')
  expect(markup).not.toContain('<strong')
  expect(markup).not.toContain(account.phone)
})
