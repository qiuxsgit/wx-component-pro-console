import { useState, type ReactNode } from 'react'
import { Alert, Button, Modal, Skeleton } from 'antd'
import { errorText } from '../lib/api'

export function ReadState({ error, retry }: { error?: unknown; retry: () => void }) {
  if (!error) return <Skeleton active paragraph={{ rows: 2 }} />
  return <Alert type="error" showIcon title={errorText(error)} action={<Button onClick={retry}>重试</Button>} />
}

export function ActionModal({ title, danger, run, close, children, disabled, okText }: {
  title: string; danger?: boolean; run: () => Promise<void | false>; close: () => void
  children: ReactNode; disabled?: boolean; okText?: string
}) {
  const [open, setOpen] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit() {
    setBusy(true)
    setError('')
    try {
      if (await run() !== false) setOpen(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : errorText(e))
    } finally {
      setBusy(false)
    }
  }
  return <Modal open={open} afterClose={close} centered title={title} okText={okText ?? title} cancelText="取消" confirmLoading={busy}
    closable={!busy} mask={{ closable: !busy }} keyboard={!busy} onCancel={() => !busy && setOpen(false)}
    okButtonProps={{ danger, disabled: disabled || !open }} cancelButtonProps={{ disabled: busy }} onOk={submit}>
    {children}
    {error && <Alert showIcon type="error" title={error} />}
  </Modal>
}
