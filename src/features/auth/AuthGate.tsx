import type { Session, User } from '@supabase/supabase-js'
import { Loader2 } from 'lucide-react'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { isSupabaseConfigured, supabase } from '../../lib/supabase'
import type { DietAllowedUser } from '../../types/database'
import { InviteOnlyScreen } from './InviteOnlyScreen'
import { MissingEnvScreen } from './MissingEnvScreen'
import { SignInScreen } from './SignInScreen'

export interface AllowedSession {
  user: User
  allowEntry: DietAllowedUser
  signOut: () => Promise<void>
}

interface AuthGateProps {
  children: (session: AllowedSession) => ReactNode
}

type GateState =
  | { status: 'loading' }
  | { status: 'signed_out' }
  | { status: 'denied'; email: string; reason: string | null }
  | { status: 'allowed'; user: User; allowEntry: DietAllowedUser }

export function AuthGate({ children }: AuthGateProps) {
  const [state, setState] = useState<GateState>({ status: 'loading' })
  const [rechecking, setRechecking] = useState(false)

  const verifyAllowlist = useCallback(async (session: Session | null) => {
    if (!supabase || !session?.user) {
      setState({ status: 'signed_out' })
      return
    }

    const email = session.user.email?.trim().toLowerCase() ?? ''
    if (!email) {
      setState({
        status: 'denied',
        email: 'Unknown account',
        reason: 'This account does not have a verified email address.',
      })
      return
    }

    const { data, error } = await supabase
      .from('diet_allowed_users')
      .select('email, active, role, daily_scan_limit, created_at')
      .ilike('email', email)
      .maybeSingle()

    if (error) {
      setState({
        status: 'denied',
        email,
        reason: 'Unable to verify invite status right now. Please try again.',
      })
      return
    }

    const row = data as DietAllowedUser | null
    if (!row || !row.active) {
      setState({
        status: 'denied',
        email,
        reason: row && !row.active
          ? 'Your PlateLog invite has been paused. Contact the workspace owner to reactivate access.'
          : null,
      })
      return
    }

    setState({
      status: 'allowed',
      user: session.user,
      allowEntry: row,
    })
  }, [])

  useEffect(() => {
    if (!supabase) return

    let active = true

    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!active) return
        void verifyAllowlist(data.session)
      })
      .catch(() => {
        if (!active) return
        setState({ status: 'signed_out' })
      })

    const { data: listener } = supabase.auth.onAuthStateChange(
      (_event, session) => {
        if (!active) return
        void verifyAllowlist(session)
      },
    )

    return () => {
      active = false
      listener.subscription.unsubscribe()
    }
  }, [verifyAllowlist])

  const handleSignOut = useCallback(async () => {
    if (!supabase) return
    await supabase.auth.signOut()
    setState({ status: 'signed_out' })
  }, [])

  const handleRecheck = useCallback(async () => {
    if (!supabase) return
    setRechecking(true)
    const { data } = await supabase.auth.getSession()
    await verifyAllowlist(data.session)
    setRechecking(false)
  }, [verifyAllowlist])

  if (!isSupabaseConfigured || !supabase) {
    return <MissingEnvScreen />
  }

  if (state.status === 'loading') {
    return (
      <main className="theme-transition flex min-h-dvh items-center justify-center bg-[var(--bg)]">
        <div className="flex flex-col items-center gap-3 text-[var(--text-muted)]">
          <Loader2 className="h-5 w-5 animate-spin text-[var(--accent)]" />
          <span className="text-xs font-medium tracking-wide">Loading PlateLog</span>
        </div>
      </main>
    )
  }

  if (state.status === 'signed_out') {
    return <SignInScreen />
  }

  if (state.status === 'denied') {
    return (
      <InviteOnlyScreen
        email={state.email}
        reason={state.reason}
        rechecking={rechecking}
        onRecheck={() => {
          void handleRecheck()
        }}
        onSignOut={() => {
          void handleSignOut()
        }}
      />
    )
  }

  return (
    <>
      {children({
        user: state.user,
        allowEntry: state.allowEntry,
        signOut: handleSignOut,
      })}
    </>
  )
}
