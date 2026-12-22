import { BarChart3, CalendarCheck2, Camera, Plus, UserRound } from 'lucide-react'
import type { ComponentType } from 'react'

export type AppTab = 'today' | 'progress' | 'profile'

interface BottomNavProps {
  activeTab: AppTab
  onSelectTab: (tab: AppTab) => void
  onOpenQuickAdd: () => void
}

const NAV_ITEMS: Array<{
  id: AppTab
  label: string
  icon: ComponentType<{ className?: string }>
}> = [
  { id: 'today', label: 'Today', icon: CalendarCheck2 },
  { id: 'progress', label: 'Progress', icon: BarChart3 },
  { id: 'profile', label: 'Profile', icon: UserRound },
]

export function BottomNav({
  activeTab,
  onSelectTab,
  onOpenQuickAdd,
}: BottomNavProps) {
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 flex justify-center">
      <div className="relative w-full max-w-[460px] px-4 pb-safe">
        {/* Thumb-friendly floating + / Camera action */}
        <button
          type="button"
          onClick={onOpenQuickAdd}
          aria-label="Add food or scan photo"
          style={{ boxShadow: 'var(--shadow-fab)' }}
          className="pointer-events-auto absolute -top-14 right-4 inline-flex h-12 items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 text-sm font-semibold text-[#062118] transition-transform duration-150 hover:brightness-105 active:scale-95"
        >
          <Plus className="h-4.5 w-4.5 stroke-[2.5]" />
          <Camera className="h-4 w-4 stroke-[2]" />
        </button>

        {/* Exactly 3 bottom tabs */}
        <nav
          aria-label="Primary navigation"
          className="theme-transition pointer-events-auto grid grid-cols-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)]/92 p-1.5 backdrop-blur-xl"
        >
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const isActive = activeTab === id
            return (
              <button
                key={id}
                type="button"
                onClick={() => onSelectTab(id)}
                aria-current={isActive ? 'page' : undefined}
                className={`theme-transition flex flex-col items-center gap-1 rounded-xl py-2 text-[11px] font-medium active:scale-95 ${
                  isActive
                    ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
                }`}
              >
                <Icon className="h-[18px] w-[18px]" />
                <span>{label}</span>
              </button>
            )
          })}
        </nav>
      </div>
    </div>
  )
}
