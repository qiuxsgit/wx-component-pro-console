import { useRef, useState } from 'react'
import { Alert, Button, Flex, Input, Modal, Typography } from 'antd'
import { api, errorText, type ApiPath } from '../lib/api'
import type { WeChatAccount } from '../lib/model'
import { AvatarCrop } from './AvatarCrop'
import { CertificateUpload } from './MPCategories'
import type { Profile } from './MPProfile'

export type Edit = { field: '搜索'; searchable: boolean } | { field: '名称' | '头像' | '简介'; info: Profile }

export function MPProfileEdit({ path, account, edit, close, saved }: {
  path: ApiPath; account: WeChatAccount; edit: Edit; close: () => void; saved: (message: string) => void
}) {
  const original = edit.field === '简介' ? edit.info.signature_info?.signature ?? '' : ''
  const [text, setText] = useState(original)
  const [file, setFile] = useState<File>()
  const [extra, setExtra] = useState<File[]>([])
  const [revision, setRevision] = useState(0)
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null)
  const [confirm, setConfirm] = useState(false)
  const [error, setError] = useState('')
  const [check, setCheck] = useState('')
  const [busy, setBusy] = useState(false)
  const submitting = useRef(false)
  const value = text.trim()
  const count = [...value].length
  const nameValid = edit.field === '名称' && value !== '' && value !== edit.info.nickname && !value.includes('小程序')
  const personal = edit.field === '名称' && edit.info.principal_type === 0
  const proof = personal ? '身份证照片' : '营业执照'
  const title = edit.field === '搜索' ? (edit.searchable ? '开启微信搜索' : '关闭微信搜索') :
    confirm ? '确认新名称' : `编辑${edit.field}`
  const okText = edit.field === '搜索' ? (edit.searchable ? '确认开启' : '确认关闭') :
    edit.field === '名称' ? (confirm ? '确认提交' : '下一步') : `保存${edit.field}`
  const valid = edit.field === '头像' ? !!canvas : edit.field === '名称' ? !!file && nameValid :
    edit.field === '搜索' || (value !== original.trim() && count <= 120 && (value.match(/\p{Script=Han}/gu)?.length ?? 0) >= 4)

  async function submit(detect = false) {
    if (submitting.current || (!detect && !valid)) return
    setError('')
    if (edit.field === '名称' && !confirm && !detect) {
      setConfirm(true)
      return
    }
    submitting.current = true
    setBusy(true)
    try {
      if (detect) {
        setCheck('')
        const result = await api<{ hit_condition: boolean; wording: string }>(`${path}/check-name`,
          { method: 'POST', body: { nick_name: value } })
        setCheck(result.wording || (result.hit_condition ? '可能需要补充证明。' : '未命中检测条件，以微信最终结果为准。'))
      } else if (edit.field === '搜索') {
        await api(`${path}/search`, { method: 'POST', body: { searchable: edit.searchable } })
        saved('搜索设置已更新')
      } else if (edit.field === '简介') {
        await api(`${path}/signature`, { method: 'POST', body: { signature: value } })
        saved('简介已提交')
      } else if (edit.field === '头像' && canvas) {
        const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
        if (!blob || blob.size > 2 * 1024 * 1024) return setError('头像导出失败，请更换图片。')
        const body = new FormData()
        body.append('file', blob, 'avatar.png')
        await api(`${path}/avatar`, { method: 'POST', body })
        saved('头像已提交')
      } else if (edit.field === '名称' && file) {
        const body = new FormData()
        body.append('nick_name', value)
        body.append(personal ? 'id_card' : 'license', file)
        for (const image of extra) body.append('extra', image)
        const result = await api<{ pending: boolean; wording?: string }>(`${path}/name`, { method: 'POST', body })
        saved((result.pending ? '名称已提交微信审核，审核通过前仍显示原名称。' : '名称已提交。') + (result.wording || ''))
      }
    } catch (cause) { setError(errorText(cause)) } finally {
      submitting.current = false
      setBusy(false)
    }
  }

  return <Modal open centered title={title} styles={{ body: { maxHeight: '65vh', overflowY: 'auto', overflowWrap: 'anywhere' } }} onCancel={() => {
    if (busy) return
    if (confirm) { setConfirm(false); setError('') } else close()
  }} onOk={() => void submit()} okText={okText} confirmLoading={busy} okButtonProps={{ disabled: !valid || busy }}
    cancelButtonProps={{ disabled: busy }} cancelText={confirm ? '返回修改' : '取消'}>
    <Flex vertical gap={12}>
      <Typography.Text type="secondary">{account.nick_name} · {account.appid}</Typography.Text>
      {edit.field === '搜索' && (edit.searchable ? '开启后，用户可以通过微信搜索找到此小程序。' : '关闭后，用户将无法通过微信搜索找到此小程序。')}
      {edit.field === '简介' && <>
        <Input.TextArea aria-label={account.account_type === 1 ? '公众号简介' : '小程序简介'} rows={4} disabled={busy} value={text}
          onChange={event => { setText(event.target.value); setError('') }} />
        <Typography.Text type="secondary">4 至 120 个字符，至少包含 4 个汉字。当前 {count} 个字符。</Typography.Text>
      </>}
      {edit.field === '头像' && <>
        <CertificateUpload name="头像" file={file} busy={busy} onChange={next => { setFile(next); setRevision(revision + 1); setError('') }} />
        {file && <AvatarCrop key={revision} file={file} onChange={setCanvas} disabled={busy} />}
        <Typography.Text type="secondary">JPG、PNG 或 GIF，最大 2 MB。保存时仅提交裁剪后的静态方图。</Typography.Text>
      </>}
      {edit.field === '名称' && (confirm ? <>
        <div>当前名称 · {edit.info.nickname || '未设置'}</div>
        <div>新名称 · <strong>{value}</strong></div>
        <div>{proof} · {file?.name}，另有补充材料 {extra.length} 张</div>
        <Alert type="warning" showIcon title="确认后将把证明材料提交给微信。新名称可能直接生效，也可能进入审核。" />
      </> : <>
        <Flex gap={8}>
          <Input aria-label="新名称" placeholder="输入新名称" value={text} disabled={busy}
            onChange={event => { setText(event.target.value); setCheck(''); setError('') }} />
          {edit.info.can_check_name && <Button disabled={busy || !nameValid} onClick={() => void submit(true)}>检测名称</Button>}
        </Flex>
        <Typography.Text type="secondary">仅通过 API 注册的小程序可修改名称。
          {edit.info.can_check_name ? '名称检测为可选操作。' : '未获得权限集 31，可跳过检测直接提交。'}</Typography.Text>
        {value.includes('小程序') && <Typography.Text type="danger">名称不能包含“小程序”。</Typography.Text>}
        {check && <Alert type="info" title={check} />}
        <div>{proof}（必填）</div>
        <CertificateUpload name={proof} file={file} busy={busy} onChange={setFile} />
        <div>补充材料（选填，最多 5 张）</div>
        {Array.from({ length: Math.min(extra.length + 1, 5) }, (_, index) =>
          <CertificateUpload key={index} name={`补充材料 ${index + 1}`} file={extra[index]} busy={busy} onChange={next => {
            const files = [...extra]
            if (next) files[index] = next
            else files.splice(index, 1)
            setExtra(files)
          }} />)}
        <Typography.Text type="secondary">JPG、PNG 或 GIF，每张最大 2 MB。确认提交时才上传材料。</Typography.Text>
      </>)}
      <div className="account-action-feedback" role="alert"><Typography.Text type="danger">{error}</Typography.Text></div>
    </Flex>
  </Modal>
}
