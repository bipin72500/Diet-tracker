import { RotateCcw, X } from 'lucide-react'

export interface ToastState {
  id: string
  message: string
  actionLabel?: string
  onAction?: () => void
}

interface UndoToastProps {
  toast: ToastState | null
  onDismiss: () => void
}

export function UndoToast({ toast, onDismiss }: UndoToastProps) {
  if (!toast) return null

  return (
    <div
      className="pointer-events-none fixed inset-x-0 bottom-[104px] z-40 flex justify-center px-4"
      role="status"
      aria-live="polite"
    >
      <div className="theme-transition pointer-events-auto flex w-full max-w-[428px] items-center justify-between gap-3 rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-4 py-3 shadow-lg">
        <span className="min-w-0 truncate text-xs font-medium text-[var(--text-primary)]">
          {toast.message}
        </span>

        <div className="flex shrink-0 items-center gap-1.5">
          {toast.onAction && toast.actionLabel && (
            <button
              type="button"
              onClick={() => {
                toast.onAction?.()
                onDismiss()
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-[var(--accent-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--accent-text)] transition-opacity hover:opacity-90 active:scale-95"
            >
              <RotateCcw className="h-3 w-3" />
              {toast.actionLabel}
            </button>
          )}
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss notification"
            className="inline-flex h-6 w-6 items-center justify-center rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  )
}
