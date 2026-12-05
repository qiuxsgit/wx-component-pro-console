import { Alert } from 'antd'

export function LegacyMPSettingsNotice() {
  return <Alert className="account-detail-notice" type="info" showIcon
    title="服务器域名和用户隐私保护指引由服务商维护。" />
}
