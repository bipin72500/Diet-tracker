import { AlertTriangle } from 'lucide-react'
import { missingEnvVars } from '../../lib/supabase'
import { ThemeToggle } from '../../components/ThemeToggle'

export function MissingEnvScreen() {
  return (
    <main className="theme-transition flex min-h-dvh items-center justify-center bg-[var(--bg)] px-5 py-10">
      <div className="w-full max-w-[400px]">
        <div className="mb-6 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-sm font-bold text-[var(--accent-text)]">
              P
            </span>
            <span className="text-sm font-semibold tracking-tight text-[var(--text-primary)]">
              PlateLog
            </span>
          </div>
          <ThemeToggle compact />
        </div>

        <section className="theme-transition rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-6">
          <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--warn-soft)] text-[var(--warn)]">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <h1 className="text-lg font-semibold tracking-tight text-[var(--text-primary)]">
            Supabase not configured
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-[var(--text-secondary)]">
            PlateLog needs your public Supabase environment variables before it
            can connect. Add them to your local <code className="rounded bg-[var(--surface-elevated)] px-1.5 py-0.5 text-xs text-[var(--text-primary)]">.env</code>{' '}
            file (or Netlify site environment) and restart the app.
          </p>

          <div className="mt-4 rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)] p-3.5">
            <p className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
              Missing variables
            </p>
            <ul className="mt-2 space-y-1.5">
              {missingEnvVars.map((name) => (
                <li
                  key={name}
                  className="font-mono text-xs text-[var(--text-primary)]"
                >
                  {name}
                </li>
              ))}
            </ul>
          </div>
          <p className="mt-4 text-xs text-[var(--text-muted)]">
            Use only the project&apos;s public anon key — never a{' '}
            <code className="font-mono">service_role</code> key.
          </p>
        </section>
      </div>
    </main>
  )
}
