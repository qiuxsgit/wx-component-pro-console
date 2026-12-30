import { useLayoutEffect, useRef, type MouseEvent } from 'react'

// 条件挂载的 Modal 关闭时直接卸载。等父层解除 disabled / inert 再恢复焦点。
export function useDialogTrigger(open: boolean) {
  const trigger = useRef<HTMLElement | null>(null)
  useLayoutEffect(() => {
    if (!open) {
      trigger.current?.focus({ preventScroll: true })
      trigger.current = null
    }
  }, [open])
  return (show: () => void) => (event: MouseEvent<HTMLElement>) => {
    trigger.current = event.currentTarget
    show()
  }
}
