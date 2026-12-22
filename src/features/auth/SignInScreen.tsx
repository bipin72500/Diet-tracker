import { ArrowLeft, Loader2, Lock, Mail, RotateCw } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ThemeToggle } from '../../components/ThemeToggle'
import { supabase } from '../../lib/supabase'

type SignInStep = 'email' | 'otp'

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const RESEND_COOLDOWN_SECONDS = 60

function formatOtpError(raw: string | undefined, context: 'send' | 'verify'): string {
  const msg = (raw ?? '').toLowerCase()

  if (
    msg.includes('rate limit') ||
    msg.includes('too many') ||
    msg.includes('security purposes') ||
    msg.includes('over_email_send') ||
    msg.includes('429')
  ) {
    return 'Too many attempts. Please wait a minute before trying again.'
  }

  if (context === 'send') {
    if (
      msg.includes('signups not allowed') ||
      msg.includes('signup is disabled') ||
      msg.includes('user not found') ||
      msg.includes('not found') ||
      msg.includes('otp_disabled')
    ) {
      return 'This email is not registered for PlateLog. Ask the workspace owner to invite you first.'
    }
    return raw || 'Unable to send OTP code right now. Please try again.'
  }

  if (
    msg.includes('expired') ||
    msg.includes('invalid') ||
    msg.includes('token') ||
    msg.includes('otp')
  ) {
    return 'Invalid or expired code. Double-check the 6 digits or request a new code.'
  }
  return raw || 'Unable to verify code. Please try again.'
}

export function SignInScreen() {
  const [step, setStep] = useState<SignInStep>('email')
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [resending, setResending] = useState(false)
  const [cooldown, setCooldown] = useState(0)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [infoMessage, setInfoMessage] = useState<string | null>(null)

  const inFlightRef = useRef(false)
  const otpInputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    if (cooldown <= 0) return
    const timer = window.setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [cooldown])

  useEffect(() => {
    if (step === 'otp') {
      const raf = window.requestAnimationFrame(() => {
        otpInputRef.current?.focus({ preventScroll: true })
      })
      return () => window.cancelAnimationFrame(raf)
    }
  }, [step])

  const normalizedEmail = email.trim().toLowerCase()

  const requestOtp = async (mode: 'initial' | 'resend') => {
    if (!supabase || inFlightRef.current) return

    if (!EMAIL_REGEX.test(normalizedEmail)) {
      setErrorMessage('Enter a valid email address (for example, you@gmail.com).')
      return
    }

    inFlightRef.current = true
    if (mode === 'resend') {
      setResending(true)
    } else {
      setSubmitting(true)
    }
    setErrorMessage(null)
    setInfoMessage(null)

    try {
      const { error } = await supabase.auth.signInWithOtp({
        email: normalizedEmail,
        options: {
          shouldCreateUser: false,
        },
      })

      if (error) {
        setErrorMessage(formatOtpError(error.message, 'send'))
        return
      }

      setCode('')
      setStep('otp')
      setCooldown(RESEND_COOLDOWN_SECONDS)
      setInfoMessage(
        mode === 'resend'
          ? 'A fresh 6-digit code was sent to your inbox.'
          : 'Check your inbox for a 6-digit sign-in code.',
      )
    } catch {
      setErrorMessage('Network error while sending OTP. Check your connection and try again.')
    } finally {
      inFlightRef.current = false
      setSubmitting(false)
      setResending(false)
    }
  }

  const handleSendSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    void requestOtp('initial')
  }

  const handleVerifySubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!supabase || inFlightRef.current) return

    const digits = code.replace(/\D/g, '').slice(0, 6)
    if (digits.length !== 6) {
      setErrorMessage('Enter the 6-digit code from your email.')
      return
    }

    inFlightRef.current = true
    setSubmitting(true)
    setErrorMessage(null)
    setInfoMessage(null)

    try {
      const { error } = await supabase.auth.verifyOtp({
        email: normalizedEmail,
        token: digits,
        type: 'email',
      })

      if (error) {
        setErrorMessage(formatOtpError(error.message, 'verify'))
      }
      // On success, AuthGate's onAuthStateChange transitions the view automatically.
    } catch {
      setErrorMessage('Network error while verifying code. Please try again.')
    } finally {
      inFlightRef.current = false
      setSubmitting(false)
    }
  }

  const handleChangeEmail = () => {
    if (inFlightRef.current) return
    setStep('email')
    setCode('')
    setErrorMessage(null)
    setInfoMessage(null)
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
            {step === 'email' ? 'Sign in' : 'Enter code'}
          </h1>
          <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
            {step === 'email'
              ? 'We’ll email a 6-digit code to your invited Gmail account.'
              : 'Enter the 6-digit code sent to your inbox.'}
          </p>

          {step === 'email' ? (
            <form onSubmit={handleSendSubmit} className="mt-6 space-y-4" noValidate>
              <div>
                <label
                  htmlFor="signin-email"
                  className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Gmail address
                </label>
                <div className="relative">
                  <Mail
                    className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
                    aria-hidden="true"
                  />
                  <input
                    id="signin-email"
                    type="email"
                    autoComplete="email"
                    inputMode="email"
                    placeholder="you@gmail.com"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value)
                      if (errorMessage) setErrorMessage(null)
                    }}
                    disabled={submitting}
                    className="theme-transition w-full rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] py-2.5 pl-10 pr-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none disabled:opacity-60"
                  />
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
                    Sending code...
                  </>
                ) : (
                  'Send OTP Code'
                )}
              </button>
            </form>
          ) : (
            <form onSubmit={handleVerifySubmit} className="mt-6 space-y-4" noValidate>
              <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3.5 py-2.5">
                <span className="truncate text-xs font-medium text-[var(--text-primary)]">
                  {normalizedEmail}
                </span>
                <button
                  type="button"
                  onClick={handleChangeEmail}
                  disabled={submitting || resending}
                  className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-[var(--accent-text)] transition-opacity hover:opacity-80 disabled:opacity-50"
                >
                  <ArrowLeft className="h-3 w-3" />
                  Change email
                </button>
              </div>

              <div>
                <label
                  htmlFor="signin-otp"
                  className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]"
                >
                  6-digit code
                </label>
                <input
                  ref={otpInputRef}
                  id="signin-otp"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  placeholder="000000"
                  value={code}
                  onChange={(e) => {
                    const digits = e.target.value.replace(/\D/g, '').slice(0, 6)
                    setCode(digits)
                    if (errorMessage) setErrorMessage(null)
                  }}
                  disabled={submitting}
                  className="theme-transition tabular-nums w-full rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-4 py-3 text-center text-xl font-semibold tracking-[0.42em] text-[var(--text-primary)] placeholder:tracking-[0.42em] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none disabled:opacity-60"
                />
              </div>

              {infoMessage && !errorMessage && (
                <p
                  role="status"
                  className="rounded-xl border border-[var(--accent)]/25 bg-[var(--accent-soft)] px-3.5 py-2.5 text-xs font-medium text-[var(--accent-text)]"
                >
                  {infoMessage}
                </p>
              )}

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
                disabled={submitting || code.length !== 6}
                className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-[#062118] transition-all hover:brightness-105 active:scale-[0.99] disabled:opacity-60"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Verifying...
                  </>
                ) : (
                  'Verify & Sign In'
                )}
              </button>

              <div className="flex justify-center pt-1">
                <button
                  type="button"
                  onClick={() => {
                    void requestOtp('resend')
                  }}
                  disabled={cooldown > 0 || resending || submitting}
                  className="tabular-nums inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-55"
                >
                  <RotateCw
                    className={`h-3.5 w-3.5 ${resending ? 'animate-spin' : ''}`}
                  />
                  {resending
                    ? 'Sending...'
                    : cooldown > 0
                      ? `Resend code in ${cooldown}s`
                      : 'Resend OTP Code'}
                </button>
              </div>
            </form>
          )}
        </section>

        <p className="mt-5 flex items-center justify-center gap-1.5 text-center text-xs text-[var(--text-muted)]">
          <Lock className="h-3.5 w-3.5" />
          Invite-only workspace · No public sign-up
        </p>
      </div>
    </main>
  )
}
