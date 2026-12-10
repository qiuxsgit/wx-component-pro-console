import { useEffect, useLayoutEffect, useRef, type KeyboardEventHandler, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

export type AiAnchor = () => { top: number; bottom: number; left: number } | undefined

export function AiPopup({ anchor, label, menu = false, thinking = false, onVisibilityChange, onDismiss, onKeyDown, children }: {
  anchor: AiAnchor; label: string; menu?: boolean; thinking?: boolean; onDismiss?: () => void
  onVisibilityChange?: (visible: boolean) => void
  onKeyDown?: KeyboardEventHandler<HTMLElement>; children: ReactNode
}) {
  const popup = useRef<HTMLElement>(null)
  const dismiss = useRef(onDismiss)
  const dismissible = !!onDismiss
  useLayoutEffect(() => { dismiss.current = onDismiss }, [onDismiss])

  useLayoutEffect(() => {
    const el = popup.current
    if (!el) return
    const place = () => {
      const rect = anchor()
      el.style.visibility = rect ? '' : 'hidden'
      onVisibilityChange?.(!!rect)
      if (!rect) return
      const width = el.offsetWidth
      const height = el.offsetHeight
      const below = rect.bottom + 8
      const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8))
      const above = below + height > window.innerHeight - 8
      el.style.left = `${left}px`
      el.style.top = `${Math.max(8, above ? rect.top - height - 8 : below)}px`
      if (thinking) {
        el.dataset.side = above ? 'above' : 'below'
        el.style.setProperty('--oa-thinking-arrow-x', `${Math.max(6, Math.min(rect.left - left, width - 14))}px`)
      }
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
  }, [anchor, thinking, onVisibilityChange])

  useEffect(() => {
    if (!dismissible) return
    function outside(event: PointerEvent) {
      if (event.target instanceof Node && !popup.current?.contains(event.target)) dismiss.current?.()
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [dismissible])

  const container = document.querySelector('.oa-editor') ?? document.body
  return createPortal(<section ref={popup} className={`oa-ai-popup${menu ? ' oa-ai-popup-menu' : ''}${thinking ? ' oa-ai-thinking-popup' : ''}`} role={thinking ? 'region' : 'dialog'}
    aria-label={label} onKeyDown={onKeyDown}>{children}</section>, container)
}
