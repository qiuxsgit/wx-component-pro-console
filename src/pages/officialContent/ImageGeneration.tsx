import { Alert, Button, Input, Modal, Space, Spin } from 'antd'
import { useEffect, useRef, useState } from 'react'
import { api, ApiError, errorText, type ApiPath } from '../../lib/api'
import { contentQuery, draftAssetURL } from '../../lib/officialContent'
import { useRequest } from '../../lib/useRequest'
import { creditBalancePath, formatCredits, notifyWorkspaceCredits, type CreditBalance } from '../../lib/workspaceCredits'
import { imageQuoteLabel, needsNewImageQuote, pendingImageJob, reusableImageJobs, type ImageJob, type ImagePurpose, type ImageQuote } from './imageJob'

export function ImageGeneration({ path, workspaceID, draftID, articleID, purpose, hint, onAdopt, onClose }: {
  path: ApiPath; workspaceID: string; draftID: string; articleID: string; purpose: ImagePurpose
  hint?: string; onAdopt: (id: string) => Promise<void>; onClose: () => void
}) {
  const [prompt, setPrompt] = useState(hint ?? '')
  const [quote, setQuote] = useState<ImageQuote>()
  const [job, setJob] = useState<ImageJob>()
  const [selectedImage, setSelectedImage] = useState<ImageJob>()
  const [newImage, setNewImage] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [adopting, setAdopting] = useState(false)
  const request = useRef<{ id: string; prompt: string; quote: ImageQuote }>(undefined)
  const listPath = contentQuery(`${path}/image-jobs`, { draft_id: draftID, article_id: articleID })
  const [list, retryList] = useRequest<{ items: ImageJob[] }>(listPath, { keepData: true })
  const [balance, refreshBalance] = useRequest<CreditBalance>(creditBalancePath(workspaceID), { keepData: true })
  const jobs = list.status === 'success' ? list.data.items : []
  const latest = job ?? (newImage ? undefined : jobs.find(item => item.purpose === purpose))
  const current = selectedImage ?? latest
  const history = reusableImageJobs(jobs, purpose, current?.id)
  const polling = pendingImageJob(latest?.state)
  const jobID = latest?.id
  const label = purpose === 'cover' ? '封面' : '配图'
  const body = { draft_id: draftID, article_id: articleID, purpose, prompt: prompt.trim() }
  const promptTooLong = new TextEncoder().encode(body.prompt).length > 2400

  useEffect(() => {
    if (!jobID || !polling) return
    const controller = new AbortController()
    let timer: number | undefined
    const poll = async () => {
      try {
        const updated = await api<ImageJob>(`${path}/image-jobs/${encodeURIComponent(jobID)}`, { signal: controller.signal })
        if (controller.signal.aborted) return
        setJob(updated)
        setError('')
        if (!pendingImageJob(updated.state)) {
          notifyWorkspaceCredits(workspaceID, 'finished')
          refreshBalance()
          retryList()
          return
        }
      } catch (cause) {
        if (controller.signal.aborted) return
        setError(errorText(cause))
      }
      timer = window.setTimeout(() => void poll(), 1500)
    }
    timer = window.setTimeout(() => void poll(), 1000)
    return () => { controller.abort(); window.clearTimeout(timer) }
  }, [jobID, path, polling, refreshBalance, retryList, workspaceID])

  async function readQuote() {
    return api<ImageQuote>(`${path}/image-jobs/quote`, { method: 'POST', body })
  }

  async function submit() {
    if (!body.prompt || promptTooLong || busy) return
    setBusy(true)
    setError('')
    try {
      if (!quote) { setQuote(await readQuote()); return }
      if (!request.current || needsNewImageQuote(request.current.quote, quote, request.current.prompt, body.prompt)) {
        request.current = { id: crypto.randomUUID(), prompt: body.prompt, quote }
      }
      try {
        const created = await api<ImageJob>(`${path}/image-jobs`, {
          method: 'POST', body: { ...body, request_id: request.current.id, points: quote.points },
        })
        setJob(created)
        notifyWorkspaceCredits(workspaceID, pendingImageJob(created.state) ? 'started' : 'finished')
        refreshBalance()
        retryList()
      } catch (cause) {
        setError(errorText(cause))
        if (!(cause instanceof ApiError) || cause.code !== 409) return
        const updated = await readQuote().catch(() => undefined)
        if (updated && needsNewImageQuote(quote, updated, body.prompt, body.prompt)) {
          setQuote(updated)
          setError('报价有更新，请确认新报价后生成。')
        }
      }
    } catch (cause) { setError(errorText(cause)) } finally { setBusy(false) }
  }

  async function adopt(id: string) {
    setAdopting(true)
    setError('')
    try { await onAdopt(id); onClose() }
    catch (cause) { setError(errorText(cause)) } finally { setAdopting(false) }
  }

  function regenerate() {
    setNewImage(true)
    setJob(undefined)
    setSelectedImage(undefined)
    setError('')
    setQuote(undefined)
    request.current = undefined
  }

  const loaded = list.status !== 'loading' || newImage
  return <Modal open centered title={`AI 生成${label}`} onCancel={() => { if (!busy && !adopting) onClose() }} footer={<Space wrap>
    <Button onClick={onClose} disabled={busy || adopting}>关闭</Button>
    {current?.state === 'succeeded' && current.asset_id && <>
      {selectedImage ? <Button onClick={() => setSelectedImage(undefined)} disabled={adopting}>返回当前任务</Button>
        : <Button onClick={regenerate} disabled={adopting}>重新生成</Button>}
      <Button type="primary" loading={adopting} onClick={() => void adopt(current.asset_id!)}>{purpose === 'cover' ? '采用并裁剪' : '采用配图'}</Button>
    </>}
    {current?.state === 'failed' && <Button type="primary" onClick={regenerate}>重新生成</Button>}
    {loaded && !current && <Button type="primary" loading={busy} disabled={!body.prompt || promptTooLong || list.status === 'error'}
      onClick={() => void submit()}>{quote ? `生成 · ${imageQuoteLabel(quote)}` : '查看报价'}</Button>}
  </Space>}>
    <div className="oa-form">
      {!loaded && <Spin />}
      {!current && list.status === 'error' && <Alert type="error" showIcon title={errorText(list.error)}
        action={<Button size="small" onClick={retryList}>重试</Button>} />}
      {!current && loaded && list.status !== 'error' && <>
        <label>图片提示词<Input.TextArea rows={4} status={promptTooLong ? 'error' : undefined} value={prompt} disabled={busy}
          onChange={event => { setPrompt(event.target.value); setQuote(undefined); setError('') }} /></label>
        {promptTooLong && <Alert type="error" showIcon title="图片提示词不能超过 2400 字节。" />}
        <span className="subtle">可用点数 {balance.status === 'success' ? `${formatCredits(balance.data.available)} 点` : '—'}</span>
        {quote && <p className="oa-image-quote"><span>{quote.model_name} · 单张{label}</span><strong>{imageQuoteLabel(quote)}</strong></p>}
      </>}
      {polling && <Alert type="info" showIcon title={`正在生成${label}`}
        description={`关闭弹窗可以继续编辑。生成结果可在此取回。${latest?.frozen_points ? ` 已冻结 ${formatCredits(latest.frozen_points)} 点。` : ''}`} />}
      {current?.state === 'succeeded' && current.asset_id && <>
        <img className="oa-generated-image" src={draftAssetURL(path, current.asset_id)} alt={`AI 生成${label}`} />
        <p className="oa-image-quote"><span>图片已保存</span>
          <strong>{current.billing_pending ? '点数待核对' : `实际扣点 ${formatCredits(current.charged_points ?? '0')} 点`}</strong></p>
      </>}
      {current?.state === 'failed' && <Alert type="error" showIcon title={current.error || '图片生成失败，请重试。'} />}
      {history.length > 0 && <div className="oa-image-history">
        <span>已生成{label}</span>
        <Space wrap size={6}>{history.map((image, index) => <Button key={image.id} aria-label={`查看已生成${label} ${index + 1}`}
          disabled={busy || adopting} onClick={() => setSelectedImage(image)}>
          <img src={draftAssetURL(path, image.asset_id)} alt="" loading="lazy" />
        </Button>)}</Space>
      </div>}
      <div className="oa-error-slot" aria-live="polite">{error && <Alert type="error" showIcon title={error} />}</div>
    </div>
  </Modal>
}
