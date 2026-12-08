import { useEffect, useLayoutEffect, useRef, type KeyboardEventHandler, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

export type AiAnchor = () => { top: number; bottom: number; left: number } | undefined

export function AiPopup({ anchor, label, menu = false, onDismiss, onKeyDown, children }: {
  anchor: AiAnchor; label: string; menu?: boolean; onDismiss: () => void
  onKeyDown?: KeyboardEventHandler<HTMLElement>; children: ReactNode
}) {
  const popup = useRef<HTMLElement>(null)
  const dismiss = useRef(onDismiss)
  useLayoutEffect(() => { dismiss.current = onDismiss }, [onDismiss])

  useLayoutEffect(() => {
    const el = popup.current
    if (!el) return
    function place() {
      const rect = anchor()
      if (!rect || !el) return
      const width = el.offsetWidth
      const height = el.offsetHeight
      const below = rect.bottom + 8
      el.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - width - 8))}px`
      el.style.top = `${Math.max(8, below + height <= window.innerHeight - 8 ? below : rect.top - height - 8)}px`
    }
    place()
    const observer = new ResizeObserver(place)
    observer.observe(el)
    window.addEventListener('resize', place)
    document.addEventListener('scroll', place, true)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', place)
      document.removeEventListener('scroll', place, true)
    }
  }, [anchor])

  useEffect(() => {
    function outside(event: PointerEvent) {
      if (event.target instanceof Node && !popup.current?.contains(event.target)) dismiss.current()
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [])

  const container = document.querySelector('.oa-editor') ?? document.body
  return createPortal(<section ref={popup} className={`oa-ai-popup${menu ? ' oa-ai-popup-menu' : ''}`} role="dialog"
    aria-label={label} onKeyDown={onKeyDown}>{children}</section>, container)
}
