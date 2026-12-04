import { Alert, Button, Space, Spin, Tag, Typography } from 'antd'
import type { ReactNode } from 'react'
import brand from './assets/brand.png'
import { ApiError, errorText } from './lib/api'
import type { WeChatAccount } from './lib/model'

export function Brand() {
  return <div className="brand"><img src={brand} width={29} height={29} alt="" /><span>微信工作台</span></div>
}

export function PageHeading({ title, action, subtitle }: { title: string; action?: ReactNode; subtitle?: ReactNode }) {
  return <header className="page-heading"><div><h1>{title}</h1>{subtitle && <div className="subtle">{subtitle}</div>}</div>{action}</header>
}

export function RequestError({ error, retry }: { error: unknown; retry?: () => void }) {
  const unavailable = error instanceof ApiError && error.code === 404
  return <Alert type="error" showIcon title={unavailable ? '无法访问此页面' : errorText(error)}
    action={retry && <Button size="small" onClick={retry}>重试</Button>} />
}

export function Loading() { return <div className="loading"><Spin /></div> }

export function AccountLabel({ account }: { account: WeChatAccount }) {
  return <div className="account-label"><strong>{account.nick_name || '微信账号'}</strong>
    <Typography.Text className="account-appid" copyable={{ text: account.appid }}>{account.appid}</Typography.Text>
  </div>
}

export function AccountStatus({ account }: { account: WeChatAccount }) {
  const authorized = account.auth_status === 1
  return <Tag color={authorized ? 'success' : 'warning'}>{authorized ? '已授权' : '需重新授权'}</Tag>
}

export function PanelHeading({ title, action }: { title: string; action?: ReactNode }) {
  return <Space className="panel-heading"><h2>{title}</h2>{action}</Space>
}
