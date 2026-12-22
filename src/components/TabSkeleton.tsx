import { Loader2 } from 'lucide-react'

export function ProgressSkeleton() {
  return (
    <div className="space-y-4 pb-6 pt-3" aria-label="Loading progress">
      <div className="flex items-center justify-between">
        <div className="h-7 w-28 animate-pulse rounded-xl bg-[var(--surface-elevated)]" />
        <div className="h-8 w-36 animate-pulse rounded-full bg-[var(--surface-elevated)]" />
      </div>
      <div className="grid grid-cols-2 gap-3">
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className="h-24 animate-pulse rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4"
          />
        ))}
      </div>
      <div className="h-56 animate-pulse rounded-3xl border border-[var(--border)] bg-[var(--surface)]" />
      <div className="h-56 animate-pulse rounded-3xl border border-[var(--border)] bg-[var(--surface)]" />
    </div>
  )
}

export function ScanSheetFallback() {
  return (
    <div className="fixed inset-x-0 bottom-0 z-50 flex justify-center">
      <div className="flex w-full max-w-[460px] items-center justify-center gap-2.5 rounded-t-[26px] border-x border-t border-[var(--border)] bg-[var(--surface)] px-5 py-8 text-xs text-[var(--text-secondary)]">
        <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
        <span>Loading scanner…</span>
      </div>
    </div>
  )
}
