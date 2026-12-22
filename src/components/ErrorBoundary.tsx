import { AlertCircle, RefreshCw } from 'lucide-react'
import { Component, type ErrorInfo, type ReactNode } from 'react'

interface ErrorBoundaryProps {
  children: ReactNode
}

interface ErrorBoundaryState {
  hasError: boolean
  message: string
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    message: '',
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected error occurred.',
    }
  }

  componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Keep production console clean and avoid logging sensitive session/image data.
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children
    }

    return (
      <main className="theme-transition flex min-h-dvh items-center justify-center bg-[var(--bg)] px-5">
        <section className="w-full max-w-[380px] rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-6 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--warn-soft)] text-[var(--warn)]">
            <AlertCircle className="h-6 w-6" />
          </div>
          <h1 className="mt-4 text-base font-semibold tracking-tight text-[var(--text-primary)]">
            Something went wrong
          </h1>
          <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-secondary)]">
            PlateLog ran into a display error. Your saved entries in Supabase are safe.
          </p>
          {this.state.message && (
            <p className="mt-3 truncate rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 font-mono text-[10px] text-[var(--text-muted)]">
              {this.state.message}
            </p>
          )}
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-3 text-sm font-semibold text-[#062118] transition-all hover:brightness-105 active:scale-[0.99]"
          >
            <RefreshCw className="h-4 w-4" />
            Reload PlateLog
          </button>
        </section>
      </main>
    )
  }
}
