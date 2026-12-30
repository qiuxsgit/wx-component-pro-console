import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import type { RegistrationAttempt } from '../lib/miniProgramRegistration'
import { RegistrationOutcome, RegistrationSteps } from './MiniProgramRegistration'

const sample: RegistrationAttempt = { id: '9007199254740993', kind: 'official', actor_name: '经办人', source_name: '示例公众号', source_appid: 'wxsource',
  status: 'partial', verification: 'unverified', appid: 'wxmini', recovery: 'authorize_existing',
  created_at: '2026-12-06T13:50:00Z', expires_at: '2026-12-06T14:00:00Z' }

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

it('分步展示扫码确认、微信创建与工作空间归属', () => {
  const awaiting = renderToStaticMarkup(<RegistrationSteps attempt={{ ...sample, status: 'awaiting_confirmation', appid: undefined }} />)
  expect(awaiting).toContain('等待扫码')
  expect(awaiting).not.toContain('注册成功')

  const processing = renderToStaticMarkup(<RegistrationSteps attempt={{ ...sample, status: 'processing' }} />)
  expect(processing).toContain('注册成功')
  expect(processing).toContain('正在处理')

  const partial = renderToStaticMarkup(<RegistrationSteps attempt={sample} />)
  expect(partial).toContain('注册成功')
  expect(partial).toContain('待完成授权')
  expect(partial).not.toContain('已加入')

  const bound = renderToStaticMarkup(<RegistrationSteps attempt={{ ...sample, status: 'succeeded' }} />)
  expect(bound).toContain('已确认')
  expect(bound).toContain('注册成功')
  expect(bound).toContain('已加入')

  const expired = renderToStaticMarkup(<RegistrationSteps attempt={{ ...sample, status: 'expired', appid: undefined }} />)
  expect(expired).toContain('已过期')
  expect(expired).not.toContain('已确认')
})

it('仅在有效的个人单笔等待核验时显示二维码和下载按钮', () => {
  const waiting: RegistrationAttempt = { ...sample, kind: 'personal', status: 'awaiting_confirmation', appid: undefined,
    source_name: 'tea***87', source_appid: undefined, authorize_url: 'https://example.com/verify', expires_at: '2099-01-01T12:00:00Z' }
  const result = (changes: Partial<RegistrationAttempt>) => renderToStaticMarkup(<RegistrationOutcome attempt={{ ...waiting, ...changes }} />)
  expect(result({})).toContain('个人注册核验码')
  expect(result({})).toContain('下载核验码')
  expect(result({ status: 'processing' })).not.toContain('下载核验码')
  expect(result({ kind: 'enterprise' })).toContain('公众平台安全助手')
  expect(result({ kind: 'enterprise' })).not.toContain('下载核验码')
  expect(result({ expires_at: '2020-01-01T12:00:00Z' })).not.toContain('下载核验码')
})
