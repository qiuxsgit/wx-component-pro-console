import { Alert, Button, Form, Input, Modal, Space, Spin } from 'antd'
import { useEffect, useState } from 'react'
import { api, ApiError, errorText } from './lib/api'

interface Challenge { captcha_id: string; image: string }
export interface CaptchaAnswer { captcha_id: string; captcha_value: string }
interface Request {
  send: (answer: CaptchaAnswer) => Promise<unknown>
  onSent: () => void
  onError?: (error: unknown) => boolean
}

export function useSmsCountdown() {
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    if (!seconds) return
    const timer = window.setTimeout(() => setSeconds(seconds - 1), 1000)
    return () => window.clearTimeout(timer)
  }, [seconds])
  return { seconds, start: () => setSeconds(60), reset: () => setSeconds(0) }
}

export function useSmsChallenge(registration = false) {
  const [form] = Form.useForm<{ value: string }>()
  const [request, setRequest] = useState<Request>()
  const [challenge, setChallenge] = useState<Challenge>()
  const [captchaError, setCaptchaError] = useState('')
  const [loading, setLoading] = useState(false)
  const [sending, setSending] = useState(false)

  async function loadCaptcha() {
    setLoading(true)
    setChallenge(undefined)
    form.resetFields()
    try {
      setChallenge(await api<Challenge>('/auth/captcha'))
    } catch (error) {
      setCaptchaError(errorText(error))
    } finally {
      setLoading(false)
    }
  }

  function open(next: Request) {
    setRequest(next)
    setCaptchaError('')
    void loadCaptcha()
  }

  async function sendCode({ value }: { value: string }) {
    if (!challenge || !request || sending) return
    setSending(true)
    setCaptchaError('')
    try {
      await request.send({ captcha_id: challenge.captcha_id, captcha_value: value })
      setRequest(undefined)
      request.onSent()
    } catch (error) {
      if (request.onError?.(error)) {
        setRequest(undefined)
        return
      }
      const fieldError = registration && error instanceof ApiError && error.subCode === 40001
      if (!fieldError) setCaptchaError(errorText(error))
      await loadCaptcha()
      if (fieldError) form.setFields([{ name: 'value', errors: [errorText(error)] }])
    } finally {
      setSending(false)
    }
  }

  const dialog = <Modal centered title="图形验证码" open={request !== undefined}
    onCancel={() => { if (!sending) setRequest(undefined) }}
    okText="发送验证码" cancelText="取消" onOk={() => form.submit()} confirmLoading={sending}
    okButtonProps={{ disabled: !challenge || loading }}>
    <Form form={form} layout="vertical" className={registration ? 'registration-form' : undefined} onFinish={sendCode}>
      <Space className="captcha-row">
        {loading ? <Spin /> : challenge && <img width="144" height="46" alt="图形验证码" src={`data:image/png;base64,${challenge.image}`} />}
        <Button onClick={() => { setCaptchaError(''); void loadCaptcha() }} disabled={sending || loading}>换一张</Button>
      </Space>
      <Form.Item name="value" label="输入图中的字符" rules={[{ required: true, message: '请输入图形验证码' }]}><Input autoComplete="off" /></Form.Item>
      {captchaError && <Alert type="error" title={captchaError} showIcon />}
    </Form>
  </Modal>

  return { open, dialog, pending: request !== undefined }
}
