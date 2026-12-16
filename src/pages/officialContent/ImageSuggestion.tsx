import { CloseOutlined, LoadingOutlined, PictureOutlined, RedoOutlined, WarningOutlined } from '@ant-design/icons'
import { Button, Input } from 'antd'
import { useEditorState, type Editor } from '@tiptap/react'
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { type ApiPath } from '../../lib/api'
import { draftAssetURL } from '../../lib/officialContent'
import { imageCost, pendingImageJob } from './imageJob'
import { imageInsertion, type ImagePlan } from './imagePlan'
import { imageSlots, slotPosition } from './imageSlot'
import { useImagePolling } from './useImagePolling'

export function ImageSuggestion({ plan, path, workspaceID, draftID, articleID, locked, editor, onApply, onChange, onDismiss, onGenerate }: {
  plan: ImagePlan; path: ApiPath; workspaceID: string; draftID: string; articleID: string; locked: boolean; editor: Editor
  onApply: (asset: string, manual: boolean) => boolean; onDismiss: () => void; onChange: (update: Partial<ImagePlan>) => void
  onGenerate: () => void
}) {
  const [host] = useState(() => document.createElement('div'))
  const [error, setError] = useState('')
  const busy = plan.submitting
  const [manual, setManual] = useState(false)
  const { job, prompt, id } = plan
  const saved = !!draftID && !!articleID
  const pending = pendingImageJob(job?.state)
  const asset = job?.state === 'succeeded' ? job.asset_id : undefined
  const failed = job?.state === 'failed' || (job?.state === 'succeeded' && !asset)
  const invalid = new TextEncoder().encode(prompt.trim()).length > 2400
  const position = useEditorState({ editor, selector: ({ editor }) => slotPosition(editor.state, id) })
  const detached = position === undefined
  const initial = useRef(plan)

  useLayoutEffect(() => {
    if (editor.isDestroyed) return
    const at = imageInsertion(editor.state.doc, initial.current)
    if (at === undefined) return
    host.className = 'oa-image-slot'
    host.contentEditable = 'false'
    editor.view.dispatch(editor.state.tr.setMeta(imageSlots, { id, position: at, host }))
    const frame = initial.current.reveal ? requestAnimationFrame(() => host.scrollIntoView({ block: 'nearest' })) : undefined
    return () => {
      if (frame !== undefined) cancelAnimationFrame(frame)
      if (!editor.isDestroyed) editor.view.dispatch(editor.state.tr.setMeta(imageSlots, { id }))
    }
  }, [editor, id, host])

  useImagePolling(path, workspaceID, job, next => {
    onChange({ job: next })
    setError('')
  }, setError)

  const apply = useEffectEvent((assetID: string) => {
    if (onApply(assetID, false)) onDismiss()
    else setManual(true)
  })
  useEffect(() => {
    if (asset && !locked && !manual) apply(asset)
  }, [asset, locked, manual])

  const label = 'AI 配图'
  const problem = error || plan.error || (invalid ? '图片描述不能超过 2400 字节' : failed ? job?.error || '生成失败，请重试。' : '')
  const card = <section className={'oa-image-suggestion' + (pending || busy ? ' is-generating' : '')} aria-label={label}
    data-image-plan={id} onKeyDown={e => e.stopPropagation()}>
    <header>
      <span className="oa-image-symbol">{pending || busy ? <LoadingOutlined /> : <PictureOutlined />}</span>
      <strong>{label}</strong>
      <small>{detached ? '原段落已移除' : '插入此处'}</small>
      <Button size="small" type="text" disabled={busy} aria-label={'移除' + label} title={pending ? '移除占位，已提交的任务将继续生成' : '移除'}
        icon={<CloseOutlined />} onClick={onDismiss} />
    </header>
    {pending || busy ? <div className="oa-image-progress" role="status">
      <PictureOutlined />
      <strong>{busy ? '正在提交…' : job?.state === 'settling' ? '正在保存图片…' : '正在生成图片…'}</strong>
      <small>{job && !busy && imageCost(job) ? imageCost(job) + ' · ' : ''}可以继续写作</small>
    </div> : asset ? <>
      <img src={draftAssetURL(path, asset)} alt={label} />
      {manual && <Button disabled={locked} onClick={() => { if (onApply(asset, true)) onDismiss() }}>
        插入光标所在段落后</Button>}
    </> : <>
      {!plan.fromChat && <Input.TextArea aria-label={label + '提示词'} autoSize={{ minRows: 2, maxRows: 5 }} value={prompt}
        placeholder="描述画面主体、风格和细节…" variant="borderless" onChange={event => {
          setError('')
          onChange({ prompt: event.target.value, job: undefined, error: undefined, requestID: undefined })
        }} />}
      <footer>
        <small>{!saved ? '生成前需保存草稿' : failed ? job && imageCost(job) : '根据提示词生成一张图片'}</small>
        <Button type="primary" size="small" autoInsertSpace={false} icon={failed ? <RedoOutlined /> : undefined}
          disabled={locked || invalid || !prompt.trim()} onClick={onGenerate}>{plan.fromChat ? '重试' : !saved ? '保存并生成' : failed ? '重新生成' : '生成'}</Button>
      </footer>
    </>}
    {problem && !busy && <div role="alert"><WarningOutlined /> {pending ? '暂时无法获取进度，正在重连。' : problem}</div>}
  </section>
  return detached ? card : createPortal(card, host)
}
