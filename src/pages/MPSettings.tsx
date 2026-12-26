import { useState } from 'react'
import { Alert, Button, Empty, Table, Tabs } from 'antd'
import { Link } from 'react-router-dom'
import type { ApiPath } from '../lib/api'
import type { WeChatAccount } from '../lib/model'
import { MPPrivacyEdit } from './MPPrivacyEdit'
import { useRequest } from '../lib/useRequest'
import { Loading, RequestError } from '../ui'

export function LegacyMPSettingsNotice() {
  return <Alert className="account-detail-notice" type="info" showIcon
    title="服务器域名由服务商维护。" />
}

export interface PrivacySetting {
  code_exist: number
  privacy_list: string[]
  privacy_desc: { privacy_key: string; privacy_desc: string }[]
  setting_list: { privacy_key: string; privacy_label: string; privacy_text: string }[]
  update_time: number
  owner_setting: {
    contact_email: string
    contact_phone: string
    contact_qq: string
    contact_weixin: string
    notice_method: string
    store_expire_timestamp: string
    ext_file_media_id: string
  }
}

interface PrivacyProps {
  path: ApiPath
  account: WeChatAccount
  canManage: boolean
}

export function PrivacySettings({ path, account, canManage }: PrivacyProps) {
  const [version, setVersion] = useState('1')
  const [settings, retry] = useRequest<PrivacySetting>(`${path}/privacy?privacy_ver=${version}`)
  const content = settings.status === 'loading' ? <Loading />
    : settings.status === 'error' ? <RequestError error={settings.error} retry={retry} />
    : version === '2' ? <DevelopmentPrivacy path={path} account={account} canManage={canManage} initial={settings.data} retry={retry} />
    : <PrivacyDetails data={settings.data} development={false} path={path} />

  return <section className="panel">
    <div className="account-privacy-heading"><h2>用户隐私保护指引</h2></div>
    <Tabs aria-label="隐私指引版本" activeKey={version} onChange={next => { setVersion(next); retry() }} destroyOnHidden items={[
      { key: '1', label: '现网版', children: version === '1' ? content : undefined },
      { key: '2', label: '开发版', children: version === '2' ? content : undefined },
    ]} />
  </section>
}

function configured(data: PrivacySetting) {
  return data.update_time > 0 || data.setting_list.length > 0
    || Object.values(data.owner_setting).some(value => value.trim() !== '')
}

export type PrivacyResult = PrivacySetting | { readback_failed: true }

function DevelopmentPrivacy({ path, account, canManage, initial, retry }: PrivacyProps & {
  initial: PrivacySetting; retry: () => void
}) {
  const [editing, setEditing] = useState(false)
  const [saved, setSaved] = useState<PrivacyResult>()
  if (saved && ('readback_failed' in saved || !configured(saved))) {
    return <Alert showIcon type="warning"
      title={'readback_failed' in saved ? '微信已接收隐私指引，暂时无法读取最新配置。请重新查询。' : '微信暂未返回本次提交的开发版指引'}
      action={<Button size="small" onClick={retry}>重新查询</Button>} />
  }
  const data = saved ?? initial
  return <>
    <div className="account-privacy-heading">
      <span role="status" className="subtle">{saved ? '开发版隐私指引已保存。' : '开发版指引随小程序代码提审，发布后可在正式版生效。'}</span>
      {canManage && <Button type="primary" onClick={() => setEditing(true)}>编辑开发版指引</Button>}
    </div>
    {canManage && editing && <MPPrivacyEdit account={account} path={`${path}/privacy`} data={data}
      close={() => setEditing(false)} saved={result => { setSaved(result); setEditing(false) }} />}
    <PrivacyDetails data={data} development path={path} />
  </>
}

function PrivacyDetails({ data, development, path }: { data: PrivacySetting; development: boolean; path: ApiPath }) {
  const owner = data.owner_setting
  const hasSetting = configured(data)
  const updated = data.update_time > 0 ? new Date(data.update_time * 1000) : null
  const labels = new Map(data.privacy_desc.map(item => [item.privacy_key, item.privacy_desc]))
  const missing = development ? data.privacy_list.filter(key => !data.setting_list.some(
    item => item.privacy_key === key && item.privacy_text.trim(),
  )).map(key => labels.get(key) || key) : []
  const groups = [
    { title: '开发者联系方式', fields: [
      ['联系邮箱', owner.contact_email], ['联系电话', owner.contact_phone], ['联系 QQ', owner.contact_qq], ['联系微信', owner.contact_weixin],
    ] },
    { title: '通知与保存', fields: [
      ['通知方式', owner.notice_method], ['保存期限', owner.store_expire_timestamp],
      ['补充文件', owner.ext_file_media_id ? '已添加' : '未添加'],
    ] },
  ]

  return <>
    {(!development || updated) && <div className="account-privacy-heading subtle">
      {!development && <span>正式版小程序用户可见的指引。</span>}
      {updated && <span>微信更新时间 <time dateTime={updated.toISOString()}>{updated.toLocaleString('zh-CN', {
        year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
      })}</time></span>}
    </div>}
    {hasSetting ? <div className="account-privacy-fields">{groups.map(group => <section key={group.title}>
      <h3>{group.title}</h3>
      <dl className="account-detail-fields">{group.fields.map(([label, value]) => <div key={label}>
        <dt>{label}</dt><dd>{value || '未填写'}</dd>
      </div>)}</dl>
    </section>)}</div> : <div className="account-privacy-empty">
      <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={`暂无${development ? '开发版' : '现网版'}指引`} />
      {development && data.code_exist === 0 && <>
        <p className="subtle">微信尚未检测到通过服务商上传的开发版代码。</p>
        <Link to={`${path}/versions`}>查看版本与发布</Link>
      </>}
    </div>}
    {(hasSetting || missing.length > 0) && <section>
      <div className="account-privacy-heading">
        <h3>隐私条目</h3>
        {data.setting_list.length > 0 && <span className="subtle">{data.setting_list.length} 项</span>}
      </div>
      {missing.length > 0 && <Alert className="account-detail-notice" type="warning" showIcon
        title={`微信检测到以下类型尚未填写用途：${missing.join('、')}。`} />}
      <Table size="small" rowKey="privacy_key" dataSource={data.setting_list} pagination={false}
        locale={{ emptyText: '无隐私条目' }} columns={[
          { title: '序号', width: 60, render: (_, __, i) => i + 1 },
          { title: '信息类型', dataIndex: 'privacy_key', width: '30%',
            render: (key: string, row) => labels.get(key) || row.privacy_label || key },
          { title: '用途说明', dataIndex: 'privacy_text', render: (value: string) => value || '待填写' },
        ]} />
    </section>}
  </>
}
