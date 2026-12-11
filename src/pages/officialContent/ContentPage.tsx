import { Alert, Button } from 'antd'
import { useEffect, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { watchAuthorization } from '../../lib/authorization'
import type { WeChatAccount, WorkspaceDetail } from '../../lib/model'
import { contentPath, type Capabilities, type Capability, type View } from '../../lib/officialContent'
import { useRequest } from '../../lib/useRequest'
import { Loading, RequestError } from '../../ui'
import { Drafts } from './Drafts'
import { Materials } from './Materials'
import { PlatformDrafts } from './PlatformDrafts'
import { Publications } from './Publications'
import './content.css'

const labels: Record<View, string> = { drafts: '平台草稿', 'wechat-drafts': '微信草稿', records: '发布记录', materials: '素材库' }

export function OfficialContentPage({ workspace, account, onReauthorize }: {
  workspace: WorkspaceDetail; account: WeChatAccount; onReauthorize: () => void
}) {
  const path = contentPath(workspace.tenant_id, account.appid)
  const [search, setSearch] = useSearchParams()
  const requested = search.get('view')
  const view: View = requested === 'wechat-drafts' || requested === 'records' || requested === 'materials' ? requested : 'drafts'
  const [capabilities, retry] = useRequest<Capabilities>(`${path}/capabilities`)
  const canManage = workspace.permissions.includes('oa.content.manage')
  const canPublish = workspace.permissions.includes('oa.publish')
  useEffect(() => watchAuthorization(workspace.tenant_id, appid => { if (appid === account.appid) retry() }),
    [workspace.tenant_id, account.appid, retry])
  return <section className="oa-content panel">
    <nav className="oa-section-nav" aria-label="内容管理">
      {(Object.keys(labels) as View[]).map(key => <button type="button" key={key} onClick={() => setSearch({ view: key })}
        aria-current={key === view ? 'page' : undefined}>{labels[key]}</button>)}
    </nav>
    <div className="oa-content-main">
      {view === 'drafts' && <PlatformDrafts path={path} canManage={canManage} />}
      {view !== 'drafts' && capabilities.status === 'loading' && <Loading />}
      {view !== 'drafts' && capabilities.status === 'error' && <RequestError error={capabilities.error} retry={retry} />}
      {capabilities.status === 'success' && <>
        {view === 'materials' && <CapabilityGate capability={capabilities.data.material} onReauthorize={onReauthorize} workspace={workspace}>
          <Materials path={path} canManage={canManage} accountName={account.nick_name} />
        </CapabilityGate>}
        {view === 'wechat-drafts' && <CapabilityGate capability={capabilities.data.draft} onReauthorize={onReauthorize} workspace={workspace}>
          <Drafts path={path} canManage={canManage} canPublish={canPublish && capabilities.data.publish.available}
            accountName={account.nick_name} showRecords={id => setSearch({ view: 'records', job: id })} />
        </CapabilityGate>}
        {view === 'records' && <Publications path={path} canPublish={canPublish} publishedCapability={capabilities.data.publish}
          accountName={account.nick_name} openJob={search.get('job') ?? undefined} onCloseJob={() => setSearch({ view: 'records' })} />}
      </>}
    </div>
  </section>
}

function CapabilityGate({ capability, workspace, onReauthorize, children }: {
  capability: Capability; workspace: WorkspaceDetail; onReauthorize: () => void; children: ReactNode
}) {
  if (capability.available) return children
  const canAuthorize = workspace.permissions.includes('authorizer.authorize')
  return <Alert type="warning" showIcon title={capability.reason === 'reauthorize' ? '此公众号的微信授权已失效' : '此公众号尚未授予内容管理权限集'}
    description={canAuthorize ? '重新授权时请检查对应的微信权限。' : '请联系工作空间管理员重新授权。'}
    action={canAuthorize && <Button size="small" onClick={onReauthorize}>重新授权</Button>} />
}
