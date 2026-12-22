import { Camera, Search } from 'lucide-react'
import { useState } from 'react'
import { BottomNav, type AppTab } from '../../components/BottomNav'
import { BottomSheet } from '../../components/BottomSheet'
import { getLocalDateKey } from '../../lib/date'
import type { DayType } from '../../types/database'
import type { AllowedSession } from '../auth/AuthGate'
import { ProfileTab } from './ProfileTab'
import { ProgressTab } from './ProgressTab'
import { TodayTab } from './TodayTab'

interface AppShellProps {
  session: AllowedSession
}

export function AppShell({ session }: AppShellProps) {
  const [activeTab, setActiveTab] = useState<AppTab>('today')
  const [selectedDate, setSelectedDate] = useState<string>(() => getLocalDateKey())
  const [dayType, setDayType] = useState<DayType>('workout')
  const [sheetOpen, setSheetOpen] = useState(false)

  return (
    <div className="theme-transition min-h-dvh bg-[var(--bg)]">
      {/* Centered mobile-first frame */}
      <div className="mx-auto flex min-h-dvh w-full max-w-[460px] flex-col px-4 pb-32 pt-safe">
        <main className="flex-1">
          {activeTab === 'today' && (
            <TodayTab
              selectedDate={selectedDate}
              onSelectDate={setSelectedDate}
              dayType={dayType}
              onChangeDayType={setDayType}
              onOpenQuickAdd={() => setSheetOpen(true)}
            />
          )}

          {activeTab === 'progress' && <ProgressTab />}

          {activeTab === 'profile' && (
            <ProfileTab
              email={session.user.email ?? session.allowEntry.email}
              allowEntry={session.allowEntry}
              onSignOut={() => {
                void session.signOut()
              }}
            />
          )}
        </main>
      </div>

      <BottomNav
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onOpenQuickAdd={() => setSheetOpen(true)}
      />

      <BottomSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title="Quick log"
        subtitle={`Selected day: ${selectedDate}`}
      >
        <div className="space-y-2.5">
          <div className="theme-transition flex items-center gap-3.5 rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)] p-4">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent-text)]">
              <Search className="h-4.5 w-4.5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                Add Food
              </p>
              <p className="text-xs text-[var(--text-secondary)]">
                Manual food engine — coming in Phase 3
              </p>
            </div>
          </div>

          <div className="theme-transition flex items-center gap-3.5 rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)] p-4">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--surface-elevated)] text-[var(--text-secondary)]">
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
    </div>
  )
}
