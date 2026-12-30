import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { Alert, Button, Spin } from 'antd'
import { QRCodeSVG } from 'qrcode.react'
import { api, errorText } from '../lib/api'
import { workspacePath } from '../lib/model'

interface Attempt { attempt_id: string; url: string }
interface Result { status: 'pending' | 'processing' | 'succeeded' | 'failed' | 'expired'; message?: string; appid?: string }

export function ScanCode({ id, authType, registrationId, open, onSuccess, onClose, onReturn }: {
  id: string; authType: number; registrationId?: string; open: boolean; onSuccess: (appid?: string) => void; onClose: () => void; onReturn: (appid: string) => void
}) {
  const [attempt, setAttempt] = useState<Attempt>()
  const [generation, setGeneration] = useState(0)
  const [result, setResult] = useState<Result>()
  const [error, setError] = useState('')
  const intro = useRef<HTMLParagraphElement>(null)
  const base = `${workspacePath(id)}/authorizers/scan-attempts` as const
  const notifySuccess = useEffectEvent(onSuccess)

  useEffect(() => {
    intro.current?.focus()
  }, [])

  useEffect(() => {
    if (!open) return
    const controller = new AbortController()
    let timer: number | undefined
    const fail = (cause: unknown) => { if (!controller.signal.aborted) setError(errorText(cause)) }
    const poll = (id: string) => {
      if (controller.signal.aborted) return
      timer = window.setTimeout(() => {
        void api<Result>(`${base}/${encodeURIComponent(id)}`, { signal: controller.signal }).then(next => {
          if (controller.signal.aborted) return
          setResult(next)
          if (next.status === 'pending' || next.status === 'processing') poll(id)
          else if (next.status === 'succeeded') notifySuccess(next.appid)
        }, fail)
      }, 2500)
    }
    void api<Attempt>(base, { signal: controller.signal, method: 'POST', body: { auth_type: authType, ...(registrationId ? { registration_id: registrationId } : {}) } }).then(next => {
      if (controller.signal.aborted) return
      setAttempt(next)
      poll(next.attempt_id)
    }, fail)
    return () => { controller.abort(); window.clearTimeout(timer) }
  }, [base, authType, registrationId, generation, open])

  const success = result?.status === 'succeeded'
  const appid = success && !registrationId ? result.appid : undefined
  const problem = error || (result?.status === 'expired' ? '二维码已过期' : result?.status === 'failed' ? result.message || '微信授权未完成' : '')
  function renew() {
    intro.current?.focus()
    setAttempt(undefined)
    setResult(undefined)
    setError('')
    setGeneration(previous => previous + 1)
  }

  return <>
    <p ref={intro} tabIndex={-1} className="scan-intro">用有管理权限的微信扫码。授权完成后，这里会显示结果。</p>
    <div className="scan-code" aria-live="polite">
      {success ? <Alert type="success" showIcon title="微信账号已加入当前工作空间" /> :
        problem ? <Alert type="warning" showIcon title={problem} /> :
        attempt ? <><QRCodeSVG value={attempt.url} size={170} marginSize={2} title="微信授权二维码" />
          <p>{result?.status === 'processing' ? '正在确认微信授权。' : '等待微信授权'}</p></> : <Spin aria-label="正在获取二维码" />}
    </div>
    <div className="scan-actions">
      {appid
        ? <Button type="primary" onClick={() => onReturn(appid)}>查看账号</Button>
        : <Button type={success ? 'primary' : 'default'} onClick={onClose}>{success ? '完成' : '关闭'}</Button>}
      {problem && <Button type="primary" onClick={renew}>重新获取二维码</Button>}
    </div>
  </>
}
