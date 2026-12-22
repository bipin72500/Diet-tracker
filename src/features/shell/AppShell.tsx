import { CalendarRange, Camera, Copy, Plus } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { BottomNav, type AppTab } from '../../components/BottomNav'
import { BottomSheet } from '../../components/BottomSheet'
import { UndoToast, type ToastState } from '../../components/UndoToast'
import { fetchDefaultPlans, fetchProfile } from '../../lib/data'
import { getLocalDateKey } from '../../lib/date'
import { generateId } from '../../lib/meals'
import type { DietDefaultPlan, DietProfile } from '../../types/database'
import type { AllowedSession } from '../auth/AuthGate'
import { DefaultPlanSheet } from '../profile/DefaultPlanSheet'
import { ProfileEditorSheet } from '../profile/ProfileEditorSheet'
import { ProfileTab } from './ProfileTab'
import { ProgressTab } from './ProgressTab'
import { TodayTab, type TodayTabHandle } from './TodayTab'

interface AppShellProps {
  session: AllowedSession
}

export function AppShell({ session }: AppShellProps) {
  const userId = session.user.id
  const [activeTab, setActiveTab] = useState<AppTab>('today')
  const [selectedDate, setSelectedDate] = useState<string>(() => getLocalDateKey())

  const [profile, setProfile] = useState<DietProfile | null>(null)
  const [defaultPlans, setDefaultPlans] = useState<DietDefaultPlan[]>([])
  const [plansLoaded, setPlansLoaded] = useState(false)

  const [quickSheetOpen, setQuickSheetOpen] = useState(false)
  const [profileSheetOpen, setProfileSheetOpen] = useState(false)
  const [planSheetOpen, setPlanSheetOpen] = useState(false)

  const [toast, setToast] = useState<ToastState | null>(null)
  const toastTimerRef = useRef<number | null>(null)
  const todayRef = useRef<TodayTabHandle | null>(null)

  const showToast = useCallback((next: ToastState) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current)
    }
    setToast(next)
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null)
      toastTimerRef.current = null
    }, 4500)
  }, [])

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current)
      toastTimerRef.current = null
    }
    setToast(null)
  }, [])

  useEffect(() => {
    let active = true
    Promise.all([fetchProfile(userId), fetchDefaultPlans(userId)])
      .then(([loadedProfile, loadedPlans]) => {
        if (!active) return
        setProfile(loadedProfile)
        setDefaultPlans(loadedPlans)
      })
      .catch(() => {
        // Individual views display retryable states as needed.
      })
      .finally(() => {
        if (active) setPlansLoaded(true)
      })

    return () => {
      active = false
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current)
      }
    }
  }, [userId])

  const handlePlanUpdated = useCallback((updated: DietDefaultPlan) => {
    setDefaultPlans((prev) => {
      const idx = prev.findIndex(
        (p) =>
          p.plan_type === updated.plan_type && p.meal_slot === updated.meal_slot,
      )
      if (idx === -1) return [...prev, updated]
      const copy = [...prev]
      copy[idx] = updated
      return copy
    })
  }, [])

  const handleSwitchTab = async (nextTab: AppTab) => {
    if (activeTab === 'today' && nextTab !== 'today') {
      await todayRef.current?.flushPendingSave()
    }
    setActiveTab(nextTab)
  }

  return (
    <div className="theme-transition min-h-dvh bg-[var(--bg)]">
      {/* Centered mobile-first frame */}
      <div className="mx-auto flex min-h-dvh w-full max-w-[460px] flex-col px-4 pb-32 pt-safe">
        <main className="flex-1">
          {activeTab === 'today' && (
            <TodayTab
              ref={todayRef}
              userId={userId}
              selectedDate={selectedDate}
              onSelectDate={setSelectedDate}
              profile={profile}
              defaultPlans={defaultPlans}
              plansLoaded={plansLoaded}
              onPlanUpdated={handlePlanUpdated}
              onOpenProfileEditor={() => setProfileSheetOpen(true)}
              onShowToast={showToast}
            />
          )}

          {activeTab === 'progress' && <ProgressTab />}

          {activeTab === 'profile' && (
            <ProfileTab
              email={session.user.email ?? session.allowEntry.email}
              allowEntry={session.allowEntry}
              profile={profile}
              defaultPlans={defaultPlans}
              onOpenProfileEditor={() => setProfileSheetOpen(true)}
              onOpenDefaultPlan={() => setPlanSheetOpen(true)}
              onSignOut={() => {
                void session.signOut()
              }}
            />
          )}
        </main>
      </div>

      <UndoToast toast={toast} onDismiss={dismissToast} />

      <BottomNav
        activeTab={activeTab}
        onSelectTab={(tab) => {
          void handleSwitchTab(tab)
        }}
        onOpenQuickAdd={() => setQuickSheetOpen(true)}
      />

      {/* Quick Actions BottomSheet wired to floating + button */}
      <BottomSheet
        open={quickSheetOpen}
        onClose={() => setQuickSheetOpen(false)}
        title="Quick log"
        subtitle={`Selected day: ${selectedDate}`}
      >
        <div className="space-y-2.5">
          <button
            type="button"
            onClick={() => {
              setQuickSheetOpen(false)
              setActiveTab('today')
              window.setTimeout(() => todayRef.current?.openAddSheet(), 50)
            }}
            className="theme-transition flex w-full items-center gap-3.5 rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)] p-4 text-left hover:border-[var(--border-strong)] active:scale-[0.99]"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent-text)]">
              <Plus className="h-4.5 w-4.5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                Add Meal Item
              </p>
              <p className="text-xs text-[var(--text-secondary)]">
                Fast manual entry for any meal slot
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              setQuickSheetOpen(false)
              setActiveTab('today')
              window.setTimeout(() => todayRef.current?.copyYesterdayAll(), 50)
            }}
            className="theme-transition flex w-full items-center gap-3.5 rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)] p-4 text-left hover:border-[var(--border-strong)] active:scale-[0.99]"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--surface-elevated)] text-[var(--text-primary)]">
              <Copy className="h-4.5 w-4.5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                Copy Yesterday&apos;s Meals
              </p>
              <p className="text-xs text-[var(--text-secondary)]">
                Imports items as Planned with fresh IDs
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              setQuickSheetOpen(false)
              setPlanSheetOpen(true)
            }}
            className="theme-transition flex w-full items-center gap-3.5 rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)] p-4 text-left hover:border-[var(--border-strong)] active:scale-[0.99]"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--surface-elevated)] text-[var(--text-primary)]">
              <CalendarRange className="h-4.5 w-4.5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                Edit Default Plan
              </p>
              <p className="text-xs text-[var(--text-secondary)]">
                Configure Workout &amp; Rest meal blueprints
              </p>
            </div>
          </button>

          <div
            aria-disabled="true"
            className="flex items-center gap-3.5 rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)] p-4 opacity-50"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--surface-elevated)] text-[var(--text-muted)]">
              <Camera className="h-4.5 w-4.5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                Scan Photo
              </p>
              <p className="text-xs text-[var(--text-secondary)]">
                Coming in Phase 5 (zero storage)
              </p>
            </div>
          </div>
        </div>
      </BottomSheet>

      <ProfileEditorSheet
        open={profileSheetOpen}
        onClose={() => setProfileSheetOpen(false)}
        userId={userId}
        profile={profile}
        onSaved={(saved) => {
          setProfile(saved)
          showToast({ id: generateId(), message: 'Profile & targets saved' })
        }}
      />

      <DefaultPlanSheet
        open={planSheetOpen}
        onClose={() => setPlanSheetOpen(false)}
        userId={userId}
        plans={defaultPlans}
        onPlanUpdated={handlePlanUpdated}
      />
    </div>
  )
}
