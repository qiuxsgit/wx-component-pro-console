import { useState } from 'react'
import { Alert, Button, Form, Input, Modal, Radio, Select, Space, Table, Tag, Typography } from 'antd'
import { focusFormError } from '../../lib/accountForms'
import { api, errorText } from '../../lib/api'
import { projectsPath, saveToken, tokensPath, type Project, type ProjectToken, type TokenFields } from '../../lib/projects'
import { useRequest } from '../../lib/useRequest'
import { RequestError, useBrand } from '../../ui'

type Action = { kind: 'issue' } | { kind: 'edit' | 'revoke'; token: ProjectToken }
const titles = { issue: '签发令牌', edit: '编辑授权', revoke: '吊销令牌' }

function TokenDialog({ tid, action, projects, close, saved }: {
  tid: string; action: Action; projects: Project[]; close: () => void; saved: (secret?: string) => void
}) {
  const [form] = Form.useForm<TokenFields>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const token = action.kind === 'issue' ? undefined : action.token
  const revoke = action.kind === 'revoke'
  async function save(fields: TokenFields) {
    if (busy) return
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

  return <Modal open centered title={titles[action.kind]} okText={action.kind === 'edit' ? '保存' : titles[action.kind]}
    cancelText="取消" confirmLoading={busy} okButtonProps={{ danger: revoke }} onCancel={() => !busy && close()} onOk={() => form.submit()}>
    <Form layout="vertical" form={form} disabled={busy} onFinish={save} initialValues={token ?? { write: false, all: false }}
      onFinishFailed={({ errorFields }) => focusFormError(form, errorFields[0].name)}>
      {revoke ? <p>吊销「{token?.name}」后，使用此令牌的所有客户端都将立即失去访问权限。此操作无法撤销。</p> : <>
        <Form.Item name="name" label="令牌名称" rules={[{ required: true, whitespace: true, message: '请输入令牌名称' }]}>
          <Input maxLength={64} placeholder="例如 办公电脑" />
        </Form.Item>
        <Form.Item name="all" label="项目范围">
          <Radio.Group options={[{ value: false, label: '指定项目' }, { value: true, label: '全部可访问项目（含未来新增）' }]} />
        </Form.Item>
        <Form.Item noStyle shouldUpdate={(before, after) => before.all !== after.all}>
          {({ getFieldValue }) => !getFieldValue('all') && <Form.Item name="project_ids" label="指定项目"
            rules={[{ required: true, type: 'array', min: 1, message: '请至少选择一个项目' }]}>
            <Select mode="multiple" allowClear showSearch={{ optionFilterProp: 'label' }} placeholder="选择项目，可多选"
              options={projects.map(p => ({ label: p.name, value: p.id }))} />
          </Form.Item>}
        </Form.Item>
        <Form.Item name="write" label="资料权限" extra="读写包含删除资料。实际访问范围始终受本人当前角色和项目分配限制。">
          <Radio.Group options={[{ value: false, label: '只读' }, { value: true, label: '读写' }]} />
        </Form.Item>
      </>}
      <div className="profile-feedback" aria-live="polite">{error && <Alert type="error" title={error} showIcon />}</div>
    </Form>
  </Modal>
}

export function Tokens({ tid, canRead }: { tid: string; canRead: boolean }) {
  const { mcpOrigin } = useBrand()
  const [tokens, reload] = useRequest<{ items: ProjectToken[] }>(tokensPath(tid))
  const [result, retry] = useRequest<{ items: Project[] }>(canRead ? projectsPath(tid) : null)
  const [action, setAction] = useState<Action>()
  const [secret, setSecret] = useState<string>()
  const projects = result.status === 'success' ? result.data.items : []
  const projectNames = new Map(projects.map(p => [p.id, p.name]))
  return <section className="table-panel">
    <div className="table-tools"><Space>MCP 地址<Typography.Text copyable>{mcpOrigin || window.location.origin}/api/v1/mcp</Typography.Text></Space>
      <Button type="primary" onClick={() => setAction({ kind: 'issue' })}>签发令牌</Button></div>
    <div className="table-tools subtle">仅列出你在当前工作空间的个人令牌。客户端使用 Bearer 令牌连接，不能使用微信访问密钥。</div>
    {result.status === 'error' && <RequestError error={result.error} retry={retry} />}
    {!canRead && <Alert type="warning" title="你还没有查看项目的权限，令牌无法列出或读取资料。写入权限取决于本人编辑权限、项目分配和令牌授权。" />}
    {tokens.status === 'error' ? <RequestError error={tokens.error} retry={reload} /> :
      <Table<ProjectToken> size="small" rowKey="id" pagination={false} loading={tokens.status === 'loading'}
        dataSource={tokens.status === 'success' ? tokens.data.items : []} locale={{ emptyText: '你还没有签发令牌' }}
        columns={[
          { title: '序号', width: 62, render: (_, _t, i) => i + 1 },
          { title: '名称', dataIndex: 'name', ellipsis: true },
          { title: '指纹', dataIndex: 'fingerprint', width: 98 },
          { title: '项目范围', ellipsis: true, render: (_, t) => t.all ? '全部可访问项目' : t.project_ids.map(id => projectNames.get(id) ?? id).join('、') },
          { title: '权限', width: 64, render: (_, t) => t.write ? '读写' : '只读' },
          { title: '签发时间', render: (_, t) => new Date(t.created_at).toLocaleString() },
          { title: '状态', width: 84, render: (_, t) => t.revoked_at ? <Tag>已吊销</Tag> : <Tag color="success">有效</Tag> },
          { title: '操作', width: 146, render: (_, token) => !token.revoked_at && <Space size={0}>
            <Button type="link" size="small" onClick={() => setAction({ kind: 'edit', token })}>编辑授权</Button>
            <Button type="link" size="small" danger onClick={() => setAction({ kind: 'revoke', token })}>吊销</Button>
          </Space> },
        ]} />}
    {action && <TokenDialog tid={tid} projects={projects} action={action} close={() => setAction(undefined)}
      saved={value => { setAction(undefined); setSecret(value); reload() }} />}
    {secret && <Modal centered open title="令牌已签发" closable={false} keyboard={false} mask={{ closable: false }}
      footer={<Button type="primary" onClick={() => setSecret(undefined)}>已保存，关闭</Button>}>
      <Alert type="warning" showIcon title="明文仅展示这一次，请立即复制并妥善保管。关闭后无法再次查看。" />
      <Typography.Text copyable style={{ display: 'block', marginTop: 16, wordBreak: 'break-all' }}>{secret}</Typography.Text>
    </Modal>}
  </section>
}
