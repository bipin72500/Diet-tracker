import { LogOut, ShieldCheck, SlidersHorizontal } from 'lucide-react'
import { ThemeToggle } from '../../components/ThemeToggle'
import type { DietAllowedUser } from '../../types/database'

interface ProfileTabProps {
  email: string
  allowEntry: DietAllowedUser
  onSignOut: () => void
}

export function ProfileTab({ email, allowEntry, onSignOut }: ProfileTabProps) {
  return (
    <div className="space-y-4 pt-1">
      <header>
        <h1 className="text-[17px] font-semibold tracking-tight text-[var(--text-primary)]">
          Profile
        </h1>
        <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
          Account, appearance, and targets
        </p>
      </header>

      {/* Account card */}
      <section className="theme-transition rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
              Signed in as
            </p>
            <p className="mt-1 truncate text-sm font-semibold text-[var(--text-primary)]">
              {email}
            </p>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--accent-soft)] px-2.5 py-1 text-[11px] font-medium text-[var(--accent-text)]">
            <ShieldCheck className="h-3.5 w-3.5" />
            {allowEntry.role}
          </span>
        </div>

        <div className="mt-4 flex items-center justify-between border-t border-[var(--border)] pt-3.5 text-xs">
          <span className="text-[var(--text-secondary)]">Daily photo scan limit</span>
          <span className="tabular-nums font-medium text-[var(--text-primary)]">
            {allowEntry.daily_scan_limit} / day
          </span>
        </div>
      </section>

      {/* Appearance card */}
      <section className="theme-transition flex items-center justify-between gap-4 rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5">
        <div>
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Appearance
          </h2>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            Matte dark or warm light
          </p>
        </div>
        <ThemeToggle />
      </section>

      {/* Phase 2 targets placeholder */}
      <section className="theme-transition rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5">
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--surface-elevated)] text-[var(--text-secondary)]">
            <SlidersHorizontal className="h-4 w-4" />
          </span>
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Stats &amp; Workout / Rest targets
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
              Body metrics, oil style preference, and automatic macro target
              calculations arrive in Phase 2.
            </p>
          </div>
        </div>
      </section>

      {/* Sign out */}
      <button
        type="button"
        onClick={onSignOut}
        className="theme-transition flex w-full items-center justify-center gap-2 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-sm font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] active:scale-[0.99]"
      >
        <LogOut className="h-4 w-4" />
        Sign out
      </button>
    </div>
  )
}
