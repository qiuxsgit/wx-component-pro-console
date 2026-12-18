import { EditOutlined } from '@ant-design/icons'
import { Alert, Button, Flex, Form, Input, Modal } from 'antd'
import { useEffect, useRef, useState } from 'react'
import { focusFormError } from '../../lib/accountForms'
import { api, ApiError, errorText, type ApiPath } from '../../lib/api'
import { profileFields, profilePath, type ProfileKey, type ProjectProfile } from '../../lib/projects'
import { useRequest } from '../../lib/useRequest'
import { Loading, RequestError } from '../../ui'

const count = (value: string) => Array.from(value).length

function ProfileDialog({ path, profile, focus, close, saved }: {
  path: ApiPath; profile: ProjectProfile; focus: ProfileKey; close: () => void; saved: () => void
}) {
  const [form] = Form.useForm<Record<ProfileKey, string>>()
  const values = Form.useWatch([], form)
  const [base, setBase] = useState(profile)
  const [conflict, setConflict] = useState(false)
  const [review, setReview] = useState<ProfileKey[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const request = useRef<AbortController>(null)
  useEffect(() => () => request.current?.abort(), [])

  const changes: Partial<Record<ProfileKey, string>> = {}
  if (values) {
    for (const [key] of profileFields) {
      if (base[key] !== values[key]) changes[key] = values[key]
    }
  }

  async function submit() {
    if (busy) return
    const controller = new AbortController()
    const { signal } = controller
    request.current = controller
    setBusy(true)
    setError('')
    try {
      if (conflict) {
        const latest = await api<ProjectProfile>(path, { signal })
        if (signal.aborted) return
        setReview(profileFields.map(([key]) => key).filter(key => key in changes && latest[key] !== base[key] && latest[key] !== changes[key]))
        form.setFieldsValue({ ...latest, ...changes })
        setBase(latest)
        setConflict(false)
      } else {
        await api(path, { method: 'PUT', body: { version: base.version, ...changes }, signal })
        if (!signal.aborted) saved()
      }
    } catch (e) {
      if (e instanceof ApiError && e.code === 409) setConflict(true)
      else setError(errorText(e))
    } finally { setBusy(false) }
  }

  return <Modal open centered width={820} title="编辑项目档案" okText="保存档案" cancelText="取消"
    mask={{ closable: false }} confirmLoading={busy} onCancel={() => !busy && close()}
    onOk={() => form.submit()} okButtonProps={{ disabled: conflict || !Object.keys(changes).length }}
    afterOpenChange={open => { if (open) form.getFieldInstance(focus)?.focus() }}>
    <p className="subtle">各项均可选，留空后保存即可清除该项。</p>
    <Form form={form} layout="vertical" disabled={busy} initialValues={base}
      onFinish={submit} onFinishFailed={({ errorFields }) => focusFormError(form, errorFields[0].name)}>
      <div className="project-profile-form">
        {profileFields.map(([key, label, hint]) =>
          <Form.Item key={key} name={key} label={label}
            extra={review.includes(key) && <div className="project-profile-latest">请核对最新内容 · {base[key] || '未填写'}</div>}
            rules={[{ validator: async (_, value: string) => {
              if (count(value) > 4000) throw new Error('每项最多 4000 个字符')
            } }]}>
            <Input.TextArea rows={4} placeholder={hint} count={{ show: true, max: 4000, strategy: count }} />
          </Form.Item>)}
      </div>
      <div className="profile-feedback" aria-live="polite">
        {conflict && <Alert type="warning" showIcon title="项目已更新，请重新读取并核对最新内容。已修改的输入会保留。"
          action={<Button size="small" onClick={submit} loading={busy}>重新读取</Button>} />}
        {error && <Alert type="error" showIcon title={error} />}
      </div>
    </Form>
  </Modal>
}

export function ProjectProfileTab({ tid, pid, editable, onSaved, revision }: {
  tid: string; pid: string; editable: boolean; onSaved: () => void; revision?: number
}) {
  const path = profilePath(tid, pid)
  const [result, reload] = useRequest<ProjectProfile>(path, { revision, keepData: true })
  const [editing, setEditing] = useState<ProfileKey>()
  const trigger = useRef<HTMLElement>(null)
  function edit(key: ProfileKey, button: HTMLElement) {
    trigger.current = button
    setEditing(key)
  }
  useEffect(() => {
    if (!editing) trigger.current?.focus()
  }, [editing])
  if (result.status === 'loading') return <Loading />
  if (result.status === 'error') return <RequestError error={result.error} retry={reload} />
  const profile = result.data
  const filled = profileFields.filter(([key]) => profile[key]).length
  return <>
    <Flex gap={12} align="center" className="project-profile-header">
      <h2>固定资料</h2>
      <span className="subtle">已填写 {filled} / {profileFields.length}</span>
      {editable && <Button type="primary" icon={<EditOutlined />} onClick={e => edit('positioning', e.currentTarget)}>
        {filled ? '编辑档案' : '填写档案'}
      </Button>}
    </Flex>
    <div className="project-profile-grid">
      {profileFields.map(([key, label]) => <section key={key}>
        <Flex justify="space-between" align="center">
          <h3>{label}</h3>
          {editable && <Button type="text" aria-label={'编辑' + label} icon={<EditOutlined />} onClick={e => edit(key, e.currentTarget)} />}
        </Flex>
        <p>{profile[key] || <span className="subtle">未填写</span>}</p>
      </section>)}
    </div>
    {editable && editing && <ProfileDialog path={path} profile={profile} focus={editing} close={() => setEditing(undefined)}
      saved={() => { setEditing(undefined); reload(); onSaved() }} />}
  </>
}
