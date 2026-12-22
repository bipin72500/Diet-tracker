import { LogOut, RefreshCw, ShieldAlert } from 'lucide-react'
import { ThemeToggle } from '../../components/ThemeToggle'

interface InviteOnlyScreenProps {
  email: string
  rechecking: boolean
  reason?: string | null
  onRecheck: () => void
  onSignOut: () => void
}

export function InviteOnlyScreen({
  email,
  rechecking,
  reason,
  onRecheck,
  onSignOut,
}: InviteOnlyScreenProps) {
  return (
    <main className="theme-transition flex min-h-dvh items-center justify-center bg-[var(--bg)] px-5 py-10">
      <div className="w-full max-w-[390px]">
        <div className="mb-8 flex items-center justify-between">
          <span className="text-[15px] font-semibold tracking-tight text-[var(--text-primary)]">
            PlateLog
          </span>
          <ThemeToggle compact />
        </div>

        <section className="theme-transition rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-6">
          <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--warn-soft)] text-[var(--warn)]">
            <ShieldAlert className="h-5 w-5" />
          </div>

          <h1 className="text-lg font-semibold tracking-tight text-[var(--text-primary)]">
            Invite-only access
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-[var(--text-secondary)]">
            {reason ??
              'This account is not currently listed on PlateLog’s active allowlist. Ask the workspace owner to invite your email.'}
          </p>

          <div className="mt-4 rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3.5 py-2.5">
            <p className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
              Signed in as
            </p>
            <p className="mt-0.5 truncate text-sm font-medium text-[var(--text-primary)]">
              {email}
            </p>
          </div>

          <div className="mt-5 flex flex-col gap-2.5">
            <button
              type="button"
              onClick={onRecheck}
              disabled={rechecking}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--surface-elevated)] px-4 py-2.5 text-sm font-medium text-[var(--text-primary)] border border-[var(--border)] transition-colors hover:border-[var(--border-strong)] active:scale-[0.99] disabled:opacity-60"
            >
              <RefreshCw
                className={`h-4 w-4 ${rechecking ? 'animate-spin' : ''}`}
              />
              {rechecking ? 'Checking...' : 'Check again'}
            </button>
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)] active:scale-[0.99]"
            >
              <LogOut className="h-4 w-4" />
              Sign out
            </button>
          </div>
        </section>
      </div>
    </main>
  )
}
