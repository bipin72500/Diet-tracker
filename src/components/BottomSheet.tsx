import { X } from 'lucide-react'
import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'

interface BottomSheetProps {
  open: boolean
  onClose: () => void
  title: string
  subtitle?: string
  confirmDismissMessage?: string
  children: ReactNode
}

const DISMISS_THRESHOLD_PX = 88

let scrollLockCount = 0
let savedBodyOverflow = ''
let savedHtmlOverflow = ''

function lockBodyScroll() {
  if (typeof document === 'undefined') return
  if (scrollLockCount === 0) {
    savedBodyOverflow = document.body.style.overflow
    savedHtmlOverflow = document.documentElement.style.overflow
    document.body.style.overflow = 'hidden'
    document.documentElement.style.overflow = 'hidden'
  }
  scrollLockCount += 1
}

function unlockBodyScroll() {
  if (typeof document === 'undefined' || scrollLockCount === 0) return
  scrollLockCount -= 1
  if (scrollLockCount === 0) {
    document.body.style.overflow = savedBodyOverflow
    document.documentElement.style.overflow = savedHtmlOverflow
  }
}

export function BottomSheet({
  open,
  onClose,
  title,
  subtitle,
  confirmDismissMessage,
  children,
}: BottomSheetProps) {
  const [mounted, setMounted] = useState(open)
  const [visible, setVisible] = useState(false)
  const [dragOffset, setDragOffset] = useState(0)
  const [dragging, setDragging] = useState(false)
  const [confirmingClose, setConfirmingClose] = useState(false)
  const dragStartY = useRef<number | null>(null)
  const panelRef = useRef<HTMLDivElement | null>(null)
  const onCloseRef = useRef(onClose)
  const historyIdRef = useRef<string | null>(null)
  const closedByPopRef = useRef(false)

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  if (open && !mounted) {
    setMounted(true)
    setDragOffset(0)
    setConfirmingClose(false)
  }

  const requestClose = () => {
    if (confirmDismissMessage && !confirmingClose) {
      setDragOffset(0)
      setConfirmingClose(true)
      return
    }
    setConfirmingClose(false)
    onClose()
  }

  useEffect(() => {
    if (open) {
      const raf = requestAnimationFrame(() => setVisible(true))
      return () => cancelAnimationFrame(raf)
    }
    const raf = requestAnimationFrame(() => {
      setVisible(false)
      setDragOffset(0)
      setConfirmingClose(false)
    })
    const timer = window.setTimeout(() => setMounted(false), 240)
    return () => {
      cancelAnimationFrame(raf)
      window.clearTimeout(timer)
    }
  }, [open])

  // Android hardware/gesture Back closes active sheet instead of exiting the PWA
  useEffect(() => {
    if (!open) return
    const sheetId = `s-${Math.random().toString(36).slice(2, 9)}`
    historyIdRef.current = sheetId
    closedByPopRef.current = false
    try {
      window.history.pushState({ ...(window.history.state ?? {}), platelogSheet: sheetId }, '')
    } catch {
      // Non-fatal in restricted contexts
    }

    const handlePopState = () => {
      if (historyIdRef.current === sheetId) {
        closedByPopRef.current = true
        historyIdRef.current = null
        onCloseRef.current()
      }
    }
    window.addEventListener('popstate', handlePopState)

    return () => {
      window.removeEventListener('popstate', handlePopState)
      if (!closedByPopRef.current && historyIdRef.current === sheetId) {
        historyIdRef.current = null
        try {
          if (window.history.state?.platelogSheet === sheetId) {
            window.history.back()
          }
        } catch {
          // Non-fatal
        }
      }
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    lockBodyScroll()

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (confirmDismissMessage && !confirmingClose) {
          setConfirmingClose(true)
        } else {
          setConfirmingClose(false)
          onClose()
        }
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    panelRef.current?.focus({ preventScroll: true })

    return () => {
      unlockBodyScroll()
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [open, onClose, confirmDismissMessage, confirmingClose])

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    dragStartY.current = event.clientY
    setDragging(true)
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (dragStartY.current === null) return
    const delta = Math.max(0, event.clientY - dragStartY.current)
    setDragOffset(delta)
  }

  const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (dragStartY.current === null) return
    const delta = Math.max(0, event.clientY - dragStartY.current)
    dragStartY.current = null
    setDragging(false)
    try {
      event.currentTarget.releasePointerCapture(event.pointerId)
    } catch {
      // Ignore if pointer capture already released.
    }
    if (delta >= DISMISS_THRESHOLD_PX) {
      requestClose()
    } else {
      setDragOffset(0)
    }
  }

  if (!mounted) return null

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bottom-sheet-title"
    >
      {/* Fade backdrop */}
      <button
        type="button"
        aria-label="Close sheet"
        onClick={requestClose}
        className={`absolute inset-0 cursor-default bg-[var(--backdrop)] backdrop-blur-[2px] transition-opacity duration-200 ${
          visible ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {/* Centered mobile-width slide-up sheet */}
      <div
        ref={panelRef}
        tabIndex={-1}
        style={{
          transform: visible ? `translateY(${dragOffset}px)` : 'translateY(100%)',
          boxShadow: 'var(--shadow-sheet)',
        }}
        className={`theme-transition relative z-10 flex max-h-[88dvh] w-full max-w-[460px] flex-col rounded-t-[26px] border-x border-t border-[var(--border)] bg-[var(--surface)] outline-none ${
          dragging ? 'transition-none' : 'transition-transform duration-250 ease-out'
        }`}
      >
        {/* Drag handle region */}
        <div
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="flex shrink-0 cursor-grab touch-none flex-col items-center pb-2 pt-3 active:cursor-grabbing"
        >
          <span
            className="h-1 w-10 rounded-full bg-[var(--border-strong)]"
            aria-hidden="true"
          />
        </div>

        <div className="flex shrink-0 items-start justify-between gap-3 px-5 pb-3 pt-1">
          <div className="min-w-0">
            <h2
              id="bottom-sheet-title"
              className="text-base font-semibold tracking-tight text-[var(--text-primary)]"
            >
              {title}
            </h2>
            {subtitle && (
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={requestClose}
            aria-label="Close"
            className="theme-transition inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] active:scale-95"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        {confirmingClose && confirmDismissMessage && (
          <div className="mx-5 mb-3 flex items-center justify-between gap-2 rounded-2xl border border-[var(--warn)]/35 bg-[var(--warn-soft)] px-3.5 py-2.5 text-xs text-[var(--warn)]">
            <span className="min-w-0 flex-1 leading-snug">{confirmDismissMessage}</span>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => setConfirmingClose(false)}
                className="rounded-lg bg-[var(--surface)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--text-primary)]"
              >
                Keep
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmingClose(false)
                  onClose()
                }}
                className="rounded-lg bg-[var(--warn)] px-2.5 py-1.5 text-[11px] font-semibold text-[#181104]"
              >
                Discard
              </button>
            </div>
          </div>
        )}

        <div className="flex-1 overflow-y-auto overscroll-contain px-5 pb-6 pt-1 pb-safe">
          {children}
        </div>
      </div>
    </div>
  )
}
