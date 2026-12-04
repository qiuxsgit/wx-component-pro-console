import { useEffect, useState } from 'react'
import { Alert, Button, Spin } from 'antd'
import { QRCodeSVG } from 'qrcode.react'
import { api, errorText } from '../lib/api'
import { workspacePath } from '../lib/model'

interface Attempt { attempt_id: string; url: string; expires_at: string }
interface Result { status: 'pending' | 'processing' | 'succeeded' | 'failed' | 'expired'; message?: string; appid?: string }

export function ScanCode({ id, authType, onSuccess }: { id: string; authType: number; onSuccess: () => void }) {
  const [attempt, setAttempt] = useState<Attempt>()
  const [generation, setGeneration] = useState(0)
  const [result, setResult] = useState<Result>()
  const [error, setError] = useState('')
  const base = `${workspacePath(id)}/authorizers/scan-attempts` as const

  useEffect(() => {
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
        }, fail)
      }, 2500)
    }
    void api<Attempt>(base, { signal: controller.signal, method: 'POST', body: { auth_type: authType } }).then(next => {
      if (controller.signal.aborted) return
      setAttempt(next)
      poll(next.attempt_id)
    }, fail)
    return () => { controller.abort(); window.clearTimeout(timer) }
  }, [base, authType, generation])

  if (result?.status === 'succeeded') return <Alert type="success" showIcon title="微信账号已加入当前工作空间"
    action={<Button onClick={onSuccess}>返回账号列表</Button>} />
  if (error || result?.status === 'expired' || result?.status === 'failed') return <Alert type="warning" showIcon
    title={error || result?.message || (result?.status === 'expired' ? '二维码已过期' : '微信授权未完成')}
    action={<Button onClick={() => { setAttempt(undefined); setResult(undefined); setError(''); setGeneration(previous => previous + 1) }}>重新获取二维码</Button>} />
  return <div className="scan-code">{attempt ? <><QRCodeSVG value={attempt.url} size={170} marginSize={2} title="微信授权二维码" />
    <p>{result?.status === 'processing' ? '正在确认微信授权。' : '请用有管理权限的微信账号扫码。'}</p></> : <Spin />}</div>
}
