import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Alert, Button, Checkbox, Form, Input, Modal, Radio, Select, Space, Table, Tag, Typography } from 'antd'
import { focusFormError } from '../../lib/accountForms'
import { api, errorText } from '../../lib/api'
import { canManageAccounts, wechatType, type WeChatAccount, type WorkspaceDetail } from '../../lib/model'
import { needsTokenAccounts, needsTokenProjects, projectsPath, saveToken, tokensPath, type Project, type ProjectToken, type TokenFields } from '../../lib/projects'
import { useRequest } from '../../lib/useRequest'
import { PageHeading, RequestError, useBrand } from '../../ui'
import { MCPConfirmation } from './Confirmation'

type Action = { kind: 'issue' } | { kind: 'edit' | 'revoke'; token: ProjectToken }
type Tools = Record<string, string[]>
const titles = { issue: '签发令牌', edit: '编辑授权', revoke: '吊销令牌' }
const analytics = {
  'mp.analytics': '小程序数据分析', 'oa.workspace_analytics': '公众号数据分析', 'mp.ad_revenue': '广告收益查询',
}
const groups = {
  工作空间: {
    'team.invite': '邀请成员', 'workspace.read': '工作空间与本人权限', 'team.read': '成员与角色', 'credits.read': '点数与流水', 'logs.read': '操作日志',
  },
  项目: {
    'project.create': '创建项目', 'project.manage': '修改项目信息', 'project.link': '关联微信账号', 'project.assign': '分配项目成员',
    'project.read': '读取项目资料', 'project.detail': '查看项目详情', 'project.edit': '编辑档案与资料', 'project.delete': '删除资料',
  },
  微信账号: {
    'account.read': '账号、权限与事件转发', 'account.refresh': '同步微信资料', 'account.dispatch': '更新事件转发',
  },
  访问密钥: {
    'key.read': '查询密钥与策略', 'key.policy': '维护权限策略', 'key.bind': '维护策略绑定',
  },
  统计查询: {
    ...analytics, 'analytics.project_filter': '按项目筛选统计数据',
  },
  小程序: {
    'mp.read': '版本、审核与配置', 'mp.qrcode': '获取体验二维码', 'mp.commit': '上传体验版', 'mp.audit': '提交审核',
    'mp.draft': '开发草稿入库并提交', 'mp.direct': '小程序发版免确认',
    'mp.auto_release': '设置自动发布', 'mp.release': '正式发布', 'mp.revert': '回退线上版本',
  },
  公众号草稿: {
    'oa.read': '读取平台草稿', 'oa.wechat': '读取微信草稿', 'oa.create': '新建、复制或导入', 'oa.add': '向已有稿增篇',
    'oa.edit': '修改单篇', 'oa.push': '确认后推送整组',
  },
  图片与写作: {
    'oa.asset': '上传草稿图片', 'oa.cover': '设置封面', 'oa.insert': '插入配图', 'oa.image': 'AI 生图（计费）', 'oa.writing': '写作助手（计费）',
  },
  发布与群发: {
    'oa.publish': '公开发布', 'oa.mass': '群发消息', 'oa.jobs': '管理发布任务', 'oa.mass_jobs': '管理群发任务',
  },
  公众号运营: {
    'oa.fans': '粉丝与标签概况', 'oa.menu_edit': '保存菜单草稿', 'oa.menu_publish': '发布菜单', 'oa.reply_edit': '修改自动回复',
    'oa.material': '查看素材', 'oa.records': '发布记录与已发图文', 'oa.analytics': '数据分析', 'oa.menu': '查看菜单', 'oa.reply': '查看和测试自动回复',
  },
}
const labels: Record<string, string> = Object.assign({}, ...Object.values(groups))

const directActions = ['mp.commit', 'mp.draft', 'mp.audit', 'mp.auto_release']

function expandsDirectAccess(fields: TokenFields, token?: ProjectToken) {
  if (!fields.grants.includes('mp.direct')) return false
  return !token?.grants.includes('mp.direct')
    || directActions.some(key => fields.grants.includes(key) && !token.grants.includes(key))
    || (!token.all_appids && (fields.all_appids || fields.appids.some(id => !token.appids.includes(id))))
}

const prerequisites: Record<string, string[]> = {
  'mp.draft': ['mp.commit'], 'key.policy': ['key.read'], 'key.bind': ['key.read'],
  'oa.create': ['oa.read'], 'oa.add': ['oa.read'], 'oa.edit': ['oa.read'], 'oa.push': ['oa.read'],
  'oa.cover': ['oa.read', 'oa.edit'], 'oa.insert': ['oa.read', 'oa.edit'], 'oa.image': ['oa.read'], 'oa.writing': ['oa.read'],
  'oa.menu_edit': ['oa.menu'], 'oa.menu_publish': ['oa.menu'], 'oa.reply_edit': ['oa.reply'],
  'oa.publish': ['oa.wechat'], 'oa.mass': ['oa.wechat'],
  'oa.jobs': ['oa.records', 'oa.publish', 'oa.wechat'], 'oa.mass_jobs': ['oa.records', 'oa.mass', 'oa.wechat'],
}

function missingPrerequisite(grants: string[], hasAnalytics: boolean) {
  if (grants.includes('mp.direct') && !directActions.some(key => grants.includes(key))) {
    return '请先勾选上传体验版、提交审核或设置自动发布。'
  }
  if (grants.includes('analytics.project_filter') && !hasAnalytics) return '按项目筛选统计数据需至少勾选一项统计查询。'
  const required = grants.flatMap(key => key.startsWith('project.') && key !== 'project.create' ? ['project.read'] : prerequisites[key] ?? [])
  const missing = Array.from(new Set(required.filter(key => !grants.includes(key))))
  if (missing.length) return '请先勾选' + missing.map(key => `「${labels[key]}」`).join('、')
}

function TokenDialog({ tid, action, projects, accounts, actions, canManageKeys, close, saved }: {
  tid: string; action: Action; projects: Project[]; accounts: WeChatAccount[]; actions: Tools; canManageKeys: boolean
  close: () => void; saved: (secret?: string) => void
}) {
  const [form] = Form.useForm<TokenFields>()
  const [review, setReview] = useState<TokenFields>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const token = action.kind === 'issue' ? undefined : action.token
  const revoke = action.kind === 'revoke'
  const grants: string[] = Form.useWatch('grants', form) ?? token?.grants ?? []
  const hasAnalytics = Object.keys(analytics).some(key => grants.includes(key))
  const canGrant = (key: string) => actions[key] !== undefined && (!key.startsWith('key.') || canManageKeys)
  const prerequisite = grants.some(key => key.startsWith('key.') && !canGrant(key))
    ? '当前无法授予密钥操作权限，请先取消相关勾选。'
    : grants.includes('mp.draft') && !canGrant('mp.draft') ? '当前无法授予开发草稿权限，请取消勾选。'
    : missingPrerequisite(grants, hasAnalytics)
  const tools = prerequisite ? [] : Array.from(new Set(grants.flatMap(grant => {
    const names = actions[grant] ?? []
    return grants.includes('mp.direct') && directActions.includes(grant)
      ? names.filter(tool => tool !== 'get_mcp_operation_result') : names
  })))
    .filter(tool => tool !== 'import_wechat_draft' || grants.includes('oa.wechat'))
  const accountOptions = accounts.map(account => ({
    label: [wechatType(account), account.nick_name, account.appid, account.auth_status !== 1 && '授权已失效'].filter(Boolean).join(' · '),
    value: account.appid,
  }))

  async function save(fields: TokenFields) {
    if (busy || (!revoke && prerequisite)) return
    if (!revoke && !review && expandsDirectAccess(fields, token)) {
      setReview(fields)
      return
    }
    setBusy(true)
    setError('')
    try {
      if (action.kind === 'revoke') {
        await api(`${tokensPath(tid)}/${action.token.id}/revoke`, { method: 'POST' })
        saved()
      } else {
        saved((await saveToken(tid, fields, token)).secret)
      }
    } catch (e) { setError(errorText(e)) } finally { setBusy(false) }
  }

  if (review) return <Modal open centered title="确认小程序发版免确认授权" okText="确认授权" cancelText="返回修改"
    okButtonProps={{ danger: true }} confirmLoading={busy} onCancel={() => !busy && setReview(undefined)} onOk={() => save(review)}>
    <p>{review.name} · {directActions.filter(key => review.grants.includes(key)).map(key => labels[key]).join('、')}</p>
    <p>{review.all_appids ? '全部可访问微信账号（含未来新增）' : review.appids.map(id =>
      accountOptions.find(option => option.value === id)?.label ?? id).join('、')}</p>
    <Alert type="warning" showIcon title="授权后，客户端可直接执行以上操作。"
      description={<>
        {review.grants.includes('mp.commit') && '提交代码将覆盖当前体验版。'}
        {review.grants.includes('mp.draft') && '共享项目入库后，其他获授权的工作空间也能使用模板。'}
        {review.grants.includes('mp.auto_release') && '开启自动发布后，审核通过的版本将直接上线。'}
      </>} />
    {error && <Alert type="error" showIcon title={error} />}
  </Modal>

  return <Modal open centered width={revoke ? 480 : 820} title={titles[action.kind]} okText={action.kind === 'edit' ? '保存' : titles[action.kind]}
    cancelText="取消" confirmLoading={busy} okButtonProps={{ danger: revoke, disabled: !revoke && !!prerequisite }}
    onCancel={() => !busy && close()} onOk={() => form.submit()}>
    <Form className="mcp-token-form" layout="vertical" form={form} disabled={busy} onFinish={save}
      initialValues={{ grants: [], all: false, all_appids: false, project_ids: [], ...token, appids: token?.appids ?? [] }}
      onValuesChange={({ grants }) => {
        if (grants && !needsTokenProjects(grants)) form.setFieldsValue({ all: false, project_ids: [] })
      }}
      onFinishFailed={({ errorFields }) => focusFormError(form, errorFields[0].name)}>
      {revoke ? <p>吊销「{token?.name}」后，使用此令牌的所有客户端都将立即失去访问权限。此操作无法撤销。</p> : <>
        <Form.Item name="name" label="令牌名称" rules={[{ required: true, whitespace: true, message: '请输入令牌名称' }]}>
          <Input maxLength={64} placeholder="例如 办公电脑" />
        </Form.Item>
        <Form.Item name="grants" label="授权操作" validateStatus={prerequisite ? 'error' : undefined}
          help={prerequisite}>
          <Checkbox.Group className="mcp-grants">
            {Object.entries(groups).map(([group, items]) => {
              const options = Object.entries(items).filter(([key]) => canGrant(key) || (key.startsWith('key.') || key === 'mp.draft') && grants.includes(key))
              return options.length > 0 && <section key={group}>
                <strong>{group}</strong>
                <div>{options.map(([key, label]) => <Checkbox key={key} value={key}>{label}</Checkbox>)}</div>
              </section>
            })}
          </Checkbox.Group>
        </Form.Item>
        {needsTokenProjects(grants) && <>
          <Form.Item name="all" label="项目范围" extra={grants.includes('analytics.project_filter') && (
            grants.includes('project.read')
              ? <Typography.Text type="warning">统计筛选与资料读取共用项目范围。扩大项目范围也会扩大资料读取范围。</Typography.Text>
              : '可查看项目名称、编号和项目内已授权的微信账号，无法读取项目档案和文件。'
          )}>
            <Radio.Group options={[{ value: false, label: '指定项目' }, { value: true, label: '全部可访问项目（含未来新增）' }]} />
          </Form.Item>
          <Form.Item noStyle shouldUpdate={(before, after) => before.all !== after.all}>
            {({ getFieldValue }) => !getFieldValue('all') && <Form.Item name="project_ids" label="指定项目"
              rules={[{ required: true, type: 'array', min: 1, message: '请至少选择一个项目' }]}>
              <Select mode="multiple" allowClear showSearch={{ optionFilterProp: 'label' }} placeholder="选择项目，可多选"
                options={projects.map(p => ({ label: p.name, value: p.id }))} />
            </Form.Item>}
          </Form.Item>
        </>}
        {needsTokenAccounts(grants) && <>
          <Form.Item name="all_appids" label="微信账号范围"
            extra={hasAnalytics
              ? '不指定项目时，可查询所有已授权微信账号的统计数据。要限制可查账号，请选择「指定微信账号」。'
              : '所选账号共用这枚令牌的功能权限，实际可用操作还受账号类型和本人权限限制。'}>
            <Radio.Group options={[
              { value: false, label: '指定微信账号' },
              { value: true, label: '全部可访问微信账号（含未来新增）' },
            ]} />
          </Form.Item>
          <Form.Item noStyle shouldUpdate={(before, after) => before.all_appids !== after.all_appids}>
            {({ getFieldValue }) => !getFieldValue('all_appids') && <Form.Item name="appids" label="可访问的微信账号"
              rules={[{ required: true, type: 'array', min: 1, message: '请至少选择一个微信账号' }]}>
              <Select mode="multiple" allowClear showSearch={{ optionFilterProp: 'label' }} options={accountOptions}
                placeholder="按名称或 AppID 搜索，可多选" />
            </Form.Item>}
          </Form.Item>
        </>}
        <div className="mcp-tool-preview">
          {prerequisite ? '请补齐所需授权后核对工具列表。' : tools.length ? <>
            <strong>预计授权 {tools.length} 个工具</strong>
            <div>{tools.map(tool => <Typography.Text code key={tool}>{tool}</Typography.Text>)}</div>
          </> : <strong>未授权任何工具，客户端连接后将看到空列表。</strong>}
          {grants.includes('oa.push') && <span>每次推送均需本人在公众号工作台确认。仅写入微信草稿箱，不会公开发布或群发。</span>}
          {tools.includes('get_mcp_operation_result') && <span>客户端可查询需人工确认的操作结果。只有你在工作台确认后才会执行这些操作。</span>}
          {grants.includes('oa.mass') && <span>按用户列表或条件筛选群发还需授权粉丝与标签概况，并使用符合条件的服务号。</span>}
          <span className="subtle">实际可用工具还取决于本人当前权限、项目及账号分配和微信授权。{token && '保存后，使用此令牌的所有客户端都会受到影响。'}</span>
        </div>
      </>}
      <div className="profile-feedback" aria-live="polite">{error && <Alert type="error" title={error} showIcon />}</div>
    </Form>
  </Modal>
}

export function TokenPage({ workspace, accounts, canRead }: { workspace: WorkspaceDetail; accounts: WeChatAccount[]; canRead: boolean }) {
  const [search, setSearch] = useSearchParams()
  const canManageKeys = canManageAccounts(workspace, 'access_key.manage')
  const ticket = search.get('mcp_confirm')
  return <>
    <PageHeading title="MCP 令牌" />
    <Tokens tid={workspace.tenant_id} accounts={accounts} canRead={canRead} canManageKeys={canManageKeys} />
    {search.size === 1 && ticket && /^[A-Za-z0-9_-]{26}$/.test(ticket) &&
      <MCPConfirmation key={ticket} workspace={workspace} ticket={ticket} accounts={accounts}
        onClose={() => setSearch({}, { replace: true })} />}
  </>
}

export function Tokens({ tid, canRead, canManageKeys = false, accounts = [] }: { tid: string; canRead: boolean; canManageKeys?: boolean; accounts?: WeChatAccount[] }) {
  const { mcpOrigin } = useBrand()
  const [tokens, reload] = useRequest<{ items: ProjectToken[]; actions: Tools }>(tokensPath(tid))
  const [result, retry] = useRequest<{ items: Project[] }>(canRead ? projectsPath(tid) : null)
  const [action, setAction] = useState<Action>()
  const [secret, setSecret] = useState<string>()
  const projects = result.status === 'success' ? result.data.items : []
  const projectNames = new Map(projects.map(p => [p.id, p.name]))
  const accountNames = new Map(accounts.map(a => [a.appid, a.nick_name]))
  const actions = tokens.status === 'success' ? tokens.data.actions : undefined
  return <section className="table-panel">
    <div className="table-tools"><Space>MCP 地址<Typography.Text copyable>{mcpOrigin || window.location.origin}/api/v1/mcp</Typography.Text></Space>
      <Button type="primary" disabled={!actions} onClick={() => setAction({ kind: 'issue' })}>签发令牌</Button></div>
    <div className="table-tools subtle">仅列出你在当前工作空间的个人令牌。客户端使用 Bearer 令牌连接，不能使用微信访问密钥。</div>
    {result.status === 'error' && <RequestError error={result.error} retry={retry} />}
    {!canRead && <Alert type="warning" title="你还没有查看项目的权限。仍可管理个人令牌，授权工作空间或微信账号操作。" />}
    {tokens.status === 'error' ? <RequestError error={tokens.error} retry={reload} /> :
      <Table<ProjectToken> size="small" rowKey="id" pagination={false} loading={tokens.status === 'loading'}
        dataSource={tokens.status === 'success' ? tokens.data.items : []} locale={{ emptyText: '你还没有签发令牌' }}
        columns={[
          { title: '序号', width: 62, render: (_, _t, i) => i + 1 },
          { title: '名称', dataIndex: 'name', ellipsis: true },
          { title: '指纹', dataIndex: 'fingerprint', width: 98 },
          { title: '项目范围', ellipsis: true, render: (_, t) => t.all ? '全部可访问项目' : t.project_ids.map(id => projectNames.get(id) ?? id).join('、') || '—' },
          { title: '微信账号', ellipsis: true, render: (_, t) => t.all_appids ? '全部可访问微信账号' : t.appids?.map(id => accountNames.get(id) || id).join('、') || '—' },
          { title: '授权操作', ellipsis: true, render: (_, t) => t.grants.map(key => labels[key] ?? key).join('、') || '无' },
          { title: '签发时间', render: (_, t) => new Date(t.created_at).toLocaleString() },
          { title: '状态', width: 84, render: (_, t) => t.revoked_at ? <Tag>已吊销</Tag> : <Tag color="success">有效</Tag> },
          { title: '操作', width: 146, render: (_, token) => !token.revoked_at && <Space size={0}>
            <Button type="link" size="small" onClick={() => setAction({ kind: 'edit', token })}>编辑授权</Button>
            <Button type="link" size="small" danger onClick={() => setAction({ kind: 'revoke', token })}>吊销</Button>
          </Space> },
        ]} />}
    {action && actions && <TokenDialog tid={tid} canManageKeys={canManageKeys} projects={projects} accounts={accounts} actions={actions} action={action} close={() => setAction(undefined)}
      saved={value => { setAction(undefined); setSecret(value); reload() }} />}
    {secret && <Modal centered open title="令牌已签发" closable={false} keyboard={false} mask={{ closable: false }}
      footer={<Button type="primary" onClick={() => setSecret(undefined)}>已保存，关闭</Button>}>
      <Alert type="warning" showIcon title="明文仅展示这一次，请立即复制并妥善保管。关闭后无法再次查看。" />
      <Typography.Text copyable style={{ display: 'block', marginTop: 16, wordBreak: 'break-all' }}>{secret}</Typography.Text>
    </Modal>}
  </section>
}
