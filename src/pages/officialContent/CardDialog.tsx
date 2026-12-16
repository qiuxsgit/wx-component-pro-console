import { Alert, Button, Input, Modal, Segmented, Select } from 'antd'
import { useState } from 'react'
import type { Editor } from '@tiptap/react'
import { NodeSelection } from '@tiptap/pm/state'
import { errorText, type ApiPath } from '../../lib/api'
import { cardAvatar, cardView, profileID, validAppID, validPage, type ArticleCard } from '../../lib/articleCards'
import { workspacePath, type WeChatAccount } from '../../lib/model'
import { uploadContentFile, uploadDraftAsset, wechatImage } from '../../lib/officialContent'
import { useRequest } from '../../lib/useRequest'
import { putCard } from './ArticleCardNode'
import { useObjectURL } from './CoverCrop'

function initialCard(editor: Editor, profile: boolean): ArticleCard {
  const { selection, doc } = editor.state
  const selected = selection instanceof NodeSelection ? selection.node : undefined
  if (selected?.attrs.card && (selected.attrs.card.kind === 'profile') === profile) return selected.attrs.card
  if (profile) return { kind: 'profile', name: '' }
  if (selected?.type.name === 'image') return { kind: 'image', name: '', image: selected.attrs.src, asset: selected.attrs.draftAsset }
  const title = selection.$from.sameParent(selection.$to) ? doc.textBetween(selection.from, selection.to) : ''
  return { kind: title ? 'text' : 'mini', name: '', title }
}

export function CardDialog({ editor, workspaceID, profile, path, platform, onClose }: {
  editor: Editor; workspaceID: string; profile: boolean; path: ApiPath; platform: boolean; onClose: () => void
}) {
  const [accounts, reload] = useRequest<{ items: WeChatAccount[] }>(`${workspacePath(workspaceID)}/authorizers`)
  const options = accounts.status === 'success' ? accounts.data.items.filter(a => a.auth_status === 1 && a.account_type === (profile ? 1 : 2)) : []
  const [source] = useState(editor.state)
  const editing = source.selection instanceof NodeSelection && !!source.selection.node.attrs.card
  const [card, setCard] = useState(() => initialCard(editor, profile))
  const [manual, setManual] = useState(editing)
  const [file, setFile] = useState<File>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const local = useObjectURL(file)
  const kind = profile ? '公众号' : '小程序'
  const needsImage = card.kind === 'mini' || card.kind === 'image'
  const preceding = source.selection.$from
  const context = preceding.parent.isTextblock && preceding.parentOffset ?
    preceding.parent.textBetween(0, preceding.parentOffset).slice(-48) :
    source.doc.textBetween(0, preceding.pos, ' ').trim().slice(-48)
  const sample = { ...card, name: card.name || kind + '名称', title: card.title || (card.kind === 'text' ? '链接文字' : '卡片标题'),
    ...(card.kind === 'compact' && { signature: card.signature?.trim() || '小程序简介' }),
    ...file && { image: local, asset: undefined } }
  const preview = cardView(sample, path)
  if (needsImage && !sample.image && !sample.asset) {
    const placeholder = document.createElement('span')
    placeholder.className = 'oa-card-placeholder'
    placeholder.textContent = card.kind === 'mini' ? '卡片封面' : '跳转图片'
    preview.insertBefore(placeholder, card.kind === 'mini' ? preview.lastChild : null)
  }
  function update(fields: Partial<ArticleCard>) {
    setCard(previous => ({ ...previous, ...fields }))
    setError('')
  }
  function fail(field: string, message: string) {
    setError(message)
    const control = document.querySelector<HTMLElement>('.oa-card-dialog [aria-label="' + field + '"]')
    control?.focus()
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      control?.animate([0, -4, 4, -2, 0].map(x => ({ transform: `translateX(${x}px)` })), { duration: 240 })
    }
  }
  async function confirm() {
    const next = { ...card, name: card.name.trim(), appid: card.appid?.trim(), path: card.path?.trim(), title: card.title?.trim() }
    if (!manual && !next.appid) return fail('选择账号', '请选择' + kind + '，或切换到手动填写。')
    if (!next.name) return fail('账号名称', '请填写账号名称。')
    if (profile) {
      next.biz = profileID(card.biz ?? '')
      if (!next.biz) return fail('名片标识', '请填写名片标识或含 __biz 的微信文章链接。')
    } else {
      if (!validAppID(next.appid ?? '')) return fail('小程序 AppID', '请填写以 wx 开头的 18 位 AppID。')
      if (!validPage(next.path ?? '')) return fail('页面路径', '请填写小程序内的页面路径，可携带查询参数。')
      if (card.kind === 'mini' && (!next.title || Array.from(next.title).length > 35)) return fail('卡片标题', '请填写不超过 35 个字的标题。')
      if (card.kind === 'compact') {
        next.signature = card.signature?.trim()
        if (!next.signature) return fail('小程序简介', '请填写小程序简介。')
      }
      if (card.kind === 'text' && !next.title) return fail('链接文字', '请填写链接文字。')
      if (needsImage && !file && !card.asset && !wechatImage(card.image)) return fail('选择图片', '请选择图片。')
    }
    if (needsImage && file) {
      const limit = platform ? 10 : 1
      if (!/^image\/(jpeg|png)$/.test(file.type) || file.size > limit * 1024 * 1024) return fail('选择图片', `请选择不超过 ${limit} MB 的 JPG 或 PNG 图片。`)
      setBusy(true)
      try {
        next.asset = undefined
        next.image = undefined
        if (platform) next.asset = (await uploadDraftAsset(path, file)).id
        else {
          next.image = wechatImage((await uploadContentFile(path, file)).url)
          if (!next.image) return fail('选择图片', '微信未返回可用的图片地址。')
        }
      } catch (cause) { setError(errorText(cause)); return } finally { setBusy(false) }
    }
    if (!editor.isEditable || editor.state.doc !== source.doc) return setError('正文已变更，请关闭后重新选择插入位置。')
    editor.view.dispatch(putCard(source, next))
    onClose()
  }

  return <Modal open centered width={866} title={(editing ? '编辑' : '插入') + kind} className="oa-card-dialog"
    okText={editing ? '保存修改' : '插入正文'} cancelText="取消" confirmLoading={busy} onOk={confirm}
    onCancel={() => { if (!busy) onClose() }}>
    <div className="oa-card-columns">
      <div className="oa-card-fields">
        <div className="oa-card-origin"><strong>{manual ? '手动填写' : '选择' + kind}</strong>
          <Button type="link" size="small" onClick={() => {
            setManual(!manual)
            update({ appid: '', name: '', avatar: undefined, signature: undefined, biz: '', alias: undefined,
              verified: undefined, service: undefined, href: undefined, from: undefined, banned: undefined })
          }}>{manual ? '从工作空间选择' : '手动填写'}</Button></div>
        {manual ? <>
          <label>账号名称<Input aria-label="账号名称" value={card.name} onChange={e => update({ name: e.target.value })} /></label>
          {!profile && <label>小程序 AppID<Input aria-label="小程序 AppID" value={card.appid} onChange={e => update({ appid: e.target.value })} /></label>}
        </> : <>
          <Select aria-label="选择账号" placeholder={'选择工作空间内已授权的' + kind} value={card.appid || undefined}
            loading={accounts.status === 'loading'} showSearch={{ optionFilterProp: 'label' }}
            notFoundContent={'没有可用的' + kind + '，可手动填写'}
            options={options.map(a => ({ value: a.appid, label: (a.nick_name || a.appid) + ' · ' + a.appid }))}
            onChange={appid => {
              const account = options.find(a => a.appid === appid)!
              update({ appid, name: account.nick_name || appid, avatar: cardAvatar(account.head_img), biz: '', service: account.service_type?.toString() })
            }} />
          {accounts.status === 'error' && <Alert type="error" title="账号列表加载失败" action={<Button size="small" onClick={reload}>重试</Button>} />}
        </>}
        {profile ? <label>名片标识<Input aria-label="名片标识" value={card.biz} placeholder="粘贴带 __biz 的文章链接或填写标识"
          onChange={e => update({ biz: e.target.value })} /><small>可以从该公众号的文章链接中复制 __biz 参数。</small></label> : <>
          <label>页面路径<Input aria-label="页面路径" placeholder="pages/index/index" value={card.path} onChange={e => update({ path: e.target.value })} /></label>
          <div>展示形式<Segmented block options={[{ label: '卡片', value: 'mini' }, { label: '小卡片', value: 'compact' }, { label: '图片', value: 'image' }, { label: '文字', value: 'text' }]}
            value={card.kind} onChange={value => update({ kind: value as ArticleCard['kind'] })} /></div>
          {card.kind === 'compact' && <label>小程序简介
            <Input.TextArea aria-label="小程序简介" rows={3} placeholder="用一段话介绍小程序" value={card.signature} onChange={e => update({ signature: e.target.value })} /></label>}
          {(card.kind === 'mini' || card.kind === 'text') && <label>{card.kind === 'mini' ? '卡片标题' : '链接文字'}
            <Input aria-label={card.kind === 'mini' ? '卡片标题' : '链接文字'} value={card.title} onChange={e => update({ title: e.target.value })} /></label>}
          {needsImage && <label>{card.kind === 'mini' ? '卡片封面' : '跳转图片'}
            <input type="file" aria-label="选择图片" accept="image/jpeg,image/png" onChange={e => { setFile(e.target.files?.[0]); setError('') }} />
            <small>{card.kind === 'mini' ? '建议 1080 × 864 像素。' : ''}{(card.asset || card.image) && !file ? '未更换时沿用原图。' : ''}</small></label>}
        </>}
        <div className="oa-error-slot" role="alert">{error && <Alert type="error" showIcon title={error} />}</div>
      </div>
      <div className="oa-card-sample">正文预览<div>{context && <p>{context}</p>}<div dangerouslySetInnerHTML={{ __html: preview.outerHTML }} /></div>
        <small>实际展示和跳转效果以微信为准。</small></div>
    </div>
  </Modal>
}
