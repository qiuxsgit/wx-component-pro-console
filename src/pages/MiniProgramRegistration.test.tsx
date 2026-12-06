import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import type { RegistrationAttempt } from '../lib/miniProgramRegistration'
import { RegistrationOutcome } from './MiniProgramRegistration'

const sample: RegistrationAttempt = { id: '9007199254740993', source_name: '示例公众号', source_appid: 'wxsource',
  status: 'partial', verification: 'unverified', appid: 'wxmini', recovery: 'authorize_existing', expires_at: '2026-12-06T14:00:00Z' }

it('保留已创建的 AppID，分别提示未获得授权和未完成归属', () => {
  const authorization = renderToStaticMarkup(<RegistrationOutcome attempt={sample} />)
  const ownership = renderToStaticMarkup(<RegistrationOutcome attempt={{ ...sample, recovery: 'contact_platform' }} />)
  expect(authorization).toContain('已注册')
  expect(authorization).toContain('未认证')
  expect(authorization).toContain('wxmini')
  expect(authorization).toContain('小程序管理员')
  expect(ownership).toContain('归属')
  expect(ownership).toContain('联系平台')
})

it('结果待确认时提供来源及尝试编号', () => {
  const page = renderToStaticMarkup(<RegistrationOutcome attempt={{ ...sample, status: 'unknown', appid: undefined, verification: 'unknown' }} />)
  expect(page).toContain('结果待确认')
  expect(page).toContain('小程序管理')
  expect(page).toContain('9007199254740993')
  expect(page).not.toContain('wxmini')
})
