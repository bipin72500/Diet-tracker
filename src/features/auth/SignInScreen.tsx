import { Eye, EyeOff, Loader2, Lock } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { ThemeToggle } from '../../components/ThemeToggle'
import { supabase } from '../../lib/supabase'

export function SignInScreen() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!supabase) return

    const trimmedEmail = email.trim().toLowerCase()
    if (!trimmedEmail || !password) {
      setErrorMessage('Enter both your email and password.')
      return
    }

    setSubmitting(true)
    setErrorMessage(null)

    const { error } = await supabase.auth.signInWithPassword({
      email: trimmedEmail,
      password,
    })

    if (error) {
      setErrorMessage(error.message || 'Unable to sign in. Check your credentials.')
    }
    setSubmitting(false)
  }

  return (
    <main className="theme-transition flex min-h-dvh items-center justify-center bg-[var(--bg)] px-5 py-10">
      <div className="w-full max-w-[390px]">
        <div className="mb-8 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent-text)]">
              <svg
                viewBox="0 0 24 24"
                className="h-5 w-5"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="8" />
                <path d="M12 4v8l5 3" />
              </svg>
            </span>
            <span className="text-[15px] font-semibold tracking-tight text-[var(--text-primary)]">
              PlateLog
            </span>
          </div>
          <ThemeToggle compact />
        </div>

        <section className="theme-transition rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-6">
          <h1 className="text-xl font-semibold tracking-tight text-[var(--text-primary)]">
            Sign in
          </h1>
          <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
            Quiet, daily nutrition tracking for invited members.
          </p>

          <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
            <div>
              <label
                htmlFor="signin-email"
                className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]"
              >
                Email
              </label>
              <input
                id="signin-email"
                type="email"
                autoComplete="email"
                inputMode="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={submitting}
                className="theme-transition w-full rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none disabled:opacity-60"
              />
            </div>

            <div>
              <label
                htmlFor="signin-password"
                className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]"
              >
                Password
              </label>
              <div className="relative">
                <input
                  id="signin-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  placeholder="Enter password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={submitting}
                  className="theme-transition w-full rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] py-2.5 pl-3.5 pr-11 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none disabled:opacity-60"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute inset-y-0 right-1 inline-flex w-9 items-center justify-center rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            {errorMessage && (
              <p
                role="alert"
                className="rounded-xl border border-[var(--warn)]/25 bg-[var(--warn-soft)] px-3.5 py-2.5 text-xs font-medium text-[var(--warn)]"
              >
                {errorMessage}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-[#062118] transition-all hover:brightness-105 active:scale-[0.99] disabled:opacity-60"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Signing in...
                </>
              ) : (
                'Continue'
              )}
            </button>
          </form>
        </section>

        <p className="mt-5 flex items-center justify-center gap-1.5 text-center text-xs text-[var(--text-muted)]">
          <Lock className="h-3.5 w-3.5" />
          Invite-only workspace · No public sign-up
        </p>
      </div>
    </main>
  )
}
