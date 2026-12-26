import { useState } from 'react'
import { ExportOutlined } from '@ant-design/icons'
import { Button, Modal, Select, Space, Typography } from 'antd'
import { accountType, members, missingPermission, type OpenAccountRow, type OpenGroup } from '../lib/openAccounts'

export const emailAccounts = (group: OpenGroup, accounts: OpenAccountRow[]) =>
  members(group, accounts).filter(a => a.checked_at && !a.check_failed && !missingPermission(a))

const external = { target: '_blank', rel: 'noopener noreferrer' }

export function OpenAccountEmail({ group, accounts, onClose }: {
  group: OpenGroup; accounts: OpenAccountRow[]; onClose: () => void
}) {
  const choices = emailAccounts(group, accounts)
  const [appid, select] = useState<string>()
  const selected = choices.find(a => a.appid === appid) ?? choices[0]
  return <Modal open centered width={580} title="完善邮箱信息" onCancel={onClose} footer={<Space>
    <Button onClick={onClose}>返回</Button>
    {selected && <Button type="primary" href="https://mp.weixin.qq.com/" {...external}>前往微信公众平台 <ExportOutlined /></Button>}
  </Space>}>
    <div className="open-stack">
      <div className="open-summary"><strong>{group.name || '未命名'}</strong>
        <div>开放平台 AppID <Typography.Text copyable>{group.open_appid}</Typography.Text></div>
      </div>
      {selected ? <>
        <span>如需独立登录微信开放平台，请设置邮箱和密码。仅获取 UnionID 可跳过这一步。</span>
        <label><strong>1. 选择已绑定的微信账号</strong>
          <Select value={selected.appid} onChange={select} options={choices.map(a => ({
            value: a.appid, label: `${a.name || '未命名'} · ${accountType(a)} · ${a.appid}`,
          }))} />
          <span>请该微信账号的管理员扫码登录微信公众平台。</span>
        </label>
        <div><strong>2. 找到绑定的开放平台账号</strong>
          <div className="open-summary">{accountType(selected) === '小程序'
            ? '设置 › 关联设置 › 绑定的微信开放平台账号'
            : '设置与开发 › 基本配置 › 已绑定的微信开放平台账号'}</div>
          核对上方开放平台 AppID，点击「完善邮箱信息」。
        </div>
        <div><strong>3. 在微信页面设置邮箱和密码</strong>
          <div>管理员再次扫码确认，按微信提示完成设置。之后可登录 <a {...external} href="https://open.weixin.qq.com/">微信开放平台</a> 继续完善资料。</div>
        </div>
        <div className="subtle">工作台无法查询邮箱设置进度。若未看到入口，请核对登录账号和绑定关系。已设置邮箱可直接登录。具体菜单以微信后台为准。
          <a {...external} href="https://developers.weixin.qq.com/doc/oplatform/Third-party_Platforms/2.0/product/Open_Platform_Account_Management.html">微信官方说明</a></div>
      </> : <span>请先绑定或核实微信账号。</span>}
    </div>
  </Modal>
}
