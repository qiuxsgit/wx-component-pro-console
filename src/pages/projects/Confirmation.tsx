import { Alert, Button, Modal, Space, Typography } from 'antd'
import { useEffect, useState } from 'react'
import { api, errorText } from '../../lib/api'
import type { KeyImpact } from '../../lib/keyPolicies'
import { ImpactTable } from '../access-keys/ImpactTable'
import { workspacePath, type WeChatAccount, type WorkspaceDetail } from '../../lib/model'
import { useRequest } from '../../lib/useRequest'
import { Loading, RequestError } from '../../ui'

type Receipt = { result: unknown; dispatch_secret?: string; warning?: string }
type Preview = {
  tool: string
  token_name: string
  arguments: Record<string, unknown>
  expires_at: number
  summary?: string
}

const operations: Record<string, [string, string]> = {
  patch_key_bindings: ['变更密钥绑定', '请核对新增或恢复的权限和账号范围。'],
  update_key_policy: ['变更权限策略', '变更将影响所有绑定此策略的密钥。已签发的微信令牌在到期前仍可能有效。'],
  set_project_authorizers: ['关联微信账号', '仅替换令牌范围内的项目关联。未列出的授权范围内账号将解除关联，范围外账号保持不变。'],
  assign_project_members: ['分配项目成员', '将替换项目成员名单。未列出的普通成员会失去对该项目的访问权限。'],
  refresh_authorizer_profile: ['同步微信资料', '将使用微信返回的最新资料和权限集更新工作空间内的账号信息。'],
  update_dispatch_config: ['配置事件转发', '请确认接收微信消息和事件的地址可信。首次配置会生成签名密钥，停用后将停止转发。'],
  invite_member: ['邀请成员', '对方接受后，将按指定角色访问工作空间。请核对手机号和角色。'],
  import_and_commit_mp_code: ['入库并提交体验版', '草稿将生成普通模板并覆盖目标体验版。提交失败时已生成的模板仍会保留。'],
  commit_mp_code: ['上传体验版', '将用所选模板和配置覆盖当前小程序体验版。'],
  submit_mp_audit: ['提交小程序审核', '将向微信提交指定体验版。若开启自动发布，审核通过后该版本将自动上线。'],
  set_mp_auto_release: ['设置自动发布', '开启后，指定审核单通过时将自动发布线上版本。关闭仅影响尚未执行的发布。'],
  release_mp_version: ['发布小程序', '审核通过的小程序版本将替换当前线上版本，影响所有使用该小程序的用户。'],
  revert_mp_version: ['回退小程序', '指定历史版本将替换当前线上版本。请核对目标版本及其数据兼容性。'],
  run_writing_assistant: ['使用写作助手', '将把下方输入提交给写作助手，并按实际用量消耗工作空间点数。'],
  create_image_job: ['创建生图任务', '将提交下方图片描述，按报价冻结工作空间点数，完成后按实际费用结算。'],
  update_auto_reply: ['修改自动回复', '更新后，公众号收到消息或事件时将按新规则回复用户。'],
  publish_menu: ['发布公众号菜单', '将更改微信用户可见的线上菜单。请核对菜单内容和操作类型。'],
  publish_article: ['公开发布图文', '图文将公开可见。定时任务到点后自动执行，请核对草稿版本和时间。'],
  mass_send: ['群发图文', '消息将发送给所选受众并占用群发额度。请核对受众、内容版本和发送时间。'],
  manage_publish_job: ['管理发布任务', '将改变指定发布任务的执行状态或时间。生效的定时任务会自动公开发布。'],
  manage_mass_job: ['管理群发任务', '将改变指定群发任务的执行状态或时间。生效的定时任务会自动向所选受众发送消息。'],
}

function incompleteResult(result: unknown) {
  if (!result || typeof result !== 'object' || !('completed' in result) || result.completed !== false) return
  const status = 'status' in result && result.status
  switch (status) {
    case 'pending': return '模板归属待核实，未提交体验版'
    case 'commit_failed': return 'template_id' in result ? '模板已入库，体验版提交失败' : '体验版提交失败'
    case 'unknown': return '结果待核实，请勿重复提交'
    case 'unrecorded': return '体验版已上传，本地记账失败'
    default: return '操作未完成'
  }
}

function Contents({ value }: { value: unknown }) {
  if (typeof value === 'string' && /^data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(value)) {
    return <img className="mcp-confirm-image" alt="体验二维码" src={value} />
  }
  return <pre>{typeof value === 'string' ? value : JSON.stringify(value, null, 2)}</pre>
}

function Fields({ value }: { value: Record<string, unknown> }) {
  return <dl>{Object.entries(value).map(([key, field]) => <div key={key}>
    <dt>{key}</dt><dd><Contents value={field} /></dd>
  </div>)}</dl>
}

export function MCPConfirmation({ workspace, accounts, ticket, onClose }: {
  workspace: WorkspaceDetail; accounts: WeChatAccount[]; ticket: string; onClose: () => void
}) {
  const path = `${workspacePath(workspace.tenant_id)}/mcp-confirmations/${ticket}` as const
  const [request, retry] = useRequest<Preview>(path)
  const data = request.status === 'success' ? request.data : undefined
  const [busy, setBusy] = useState<'approve' | 'cancel'>()
  const [outcome, setOutcome] = useState<Receipt & { approved: boolean }>()
  const [error, setError] = useState('')
  const [now, setNow] = useState(Date.now)
  const expires = (data?.expires_at ?? 0) * 1000
  const expired = expires <= now
  const operation = data && operations[data.tool]
  const keyChange = data?.tool === 'patch_key_bindings' || data?.tool === 'update_key_policy'
    ? data.arguments as { change: Record<string, unknown>; impact: KeyImpact } : undefined
  const account = accounts.find(row => row.appid === data?.arguments.appid)
  useEffect(() => {
    if (!expires || expired || outcome) return
    const timer = window.setTimeout(() => setNow(Date.now()), Math.max(0, expires - Date.now()))
    return () => window.clearTimeout(timer)
  }, [expires, expired, outcome])

  const failure = incompleteResult(outcome?.result)
  async function decide(decision: 'approve' | 'cancel') {
    if (!data || busy || outcome || Date.now() >= expires || decision === 'approve' && !operation) return
    setBusy(decision)
    try {
      const receipt = await api<Receipt>(path, { method: 'POST', body: { decision } })
      setOutcome({ ...receipt, approved: decision === 'approve' })
    } catch (cause) { setError(errorText(cause)) }
    finally { setBusy(undefined) }
  }

  return <Modal open centered width={keyChange ? 920 : 760} title={operation?.[0] ?? '确认 MCP 操作'} onCancel={onClose}
    mask={{ closable: false }} closable={!busy && !outcome?.dispatch_secret} keyboard={!busy && !outcome?.dispatch_secret} footer={data && !outcome && !error ? <Space>
      {expired ? <Button onClick={onClose}>关闭</Button> :
        <Button disabled={!!busy} loading={busy === 'cancel'} onClick={() => void decide('cancel')}>取消操作</Button>}
      <Button danger type="primary" disabled={!operation || expired || !!busy} loading={busy === 'approve'}
        onClick={() => void decide('approve')}>确认执行</Button>
    </Space> : <Button type={outcome?.dispatch_secret ? 'primary' : 'default'} onClick={onClose}>{outcome?.dispatch_secret ? '已保存，关闭' : '关闭'}</Button>}>
    <div className="mcp-confirm">
      {request.status === 'error' ? <RequestError error={request.error} retry={retry} /> : !data ? <Loading /> : <>
        <strong>{workspace.name}（{workspace.tenant_id}） · {data.token_name}{account && ' · ' + account.nick_name}</strong>
        {outcome ? <>
          <Alert showIcon type={failure ? 'error' : 'success'} title={failure ?? (outcome.approved ? '操作已提交' : '操作已取消')} />
          {outcome.warning && <Alert showIcon type="warning" title={outcome.warning} />}
          {outcome.dispatch_secret && <>
            <Alert showIcon type="warning" title="事件转发签名密钥仅展示这一次，请立即复制并妥善保管。不会发送给 MCP 客户端。" />
            <Typography.Text copyable>{outcome.dispatch_secret}</Typography.Text>
          </>}
          {outcome.result && typeof outcome.result === 'object' && !Array.isArray(outcome.result)
            ? <Fields value={outcome.result as Record<string, unknown>} /> : <Contents value={outcome.result} />}
        </> : <>
          <Alert showIcon type="warning" title={operation?.[1] ?? '当前版本无法识别此操作，请刷新后核对。'} />
          <span className="subtle">{data.tool} · {expired ? '请求已过期，请重新发起。' : '确认截止时间 ' + new Date(expires).toLocaleString()}</span>
          {data.summary && <Contents value={data.summary} />}
          {error && <Alert type="error" showIcon title={error} description="请先核对操作结果，再决定是否重新发起请求。" />}
          {keyChange ? <>
            <ImpactTable items={keyChange.impact.keys} actions={[]} names={new Map(accounts.map(a => [a.appid, a.nick_name]))} />
            <Fields value={keyChange.change} />
          </> : <Fields value={data.arguments} />}
        </>}
      </>}
    </div>
  </Modal>
}
