import { BarChart3 } from 'lucide-react'

export function ProgressTab() {
  return (
    <div className="space-y-5 pt-1">
      <header>
        <h1 className="text-[17px] font-semibold tracking-tight text-[var(--text-primary)]">
          Progress
        </h1>
        <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
          Trends, bodyweight, and backups
        </p>
      </header>

      <section className="theme-transition rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-6">
        <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent-text)]">
          <BarChart3 className="h-5 w-5" />
        </div>
        <h2 className="mt-4 text-base font-semibold tracking-tight text-[var(--text-primary)]">
          No trend data yet
        </h2>
        <p className="mt-1.5 text-sm leading-relaxed text-[var(--text-secondary)]">
          Once meals are tracked, 7D / 30D / 90D charts (with no zero-fill),
          bodyweight trend adjustments, history search, and CSV/JSON exports will
          appear here in Phase 4.
        </p>
      </section>
    </div>
  )
}
