import { useState, type ReactNode } from 'react'
import { Alert, Button, Modal, Skeleton, type ModalProps } from 'antd'
import { errorText } from '../lib/api'

export function ReadState({ error, retry }: { error?: unknown; retry: () => void }) {
  if (!error) return <Skeleton active paragraph={{ rows: 2 }} />
  return <Alert type="error" showIcon title={errorText(error)} action={<Button onClick={retry}>重试</Button>} />
}

export function ActionModal({ title, danger, run, close, children, disabled, okText, modalProps, footerNotice }: {
  title: ReactNode; danger?: boolean; run: () => Promise<void | false>; close: () => void
  children: ReactNode; disabled?: boolean; okText?: string
  modalProps?: Pick<ModalProps, 'width' | 'styles'>; footerNotice?: ReactNode
}) {
  const [open, setOpen] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit() {
    if (busy || disabled || !open) return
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
  const failure = error && <Alert showIcon type="error" title={error} />
  return <Modal {...modalProps} open={open} afterClose={close} centered title={title} okText={okText ?? title} cancelText="取消" confirmLoading={busy}
    closable={!busy} mask={{ closable: !busy }} keyboard={!busy} onCancel={() => !busy && setOpen(false)}
    okButtonProps={{ danger, disabled: disabled || !open }} cancelButtonProps={{ disabled: busy }} onOk={submit}
    footer={footerNotice === undefined ? undefined : buttons => <>
      {(failure || footerNotice) && <div style={{ display: 'grid', gap: 8, maxHeight: 112, overflowY: 'auto', marginBottom: 12, textAlign: 'start' }}>
        {failure}{footerNotice}
      </div>}
      {buttons}
    </>}>
    {children}
    {footerNotice === undefined && failure}
  </Modal>
}
