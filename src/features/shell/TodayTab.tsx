import { Dumbbell, Leaf, Utensils } from 'lucide-react'
import { DayStrip } from '../../components/DayStrip'
import { formatFriendlyDate } from '../../lib/date'
import type { DayType } from '../../types/database'

interface TodayTabProps {
  selectedDate: string
  onSelectDate: (dateKey: string) => void
  dayType: DayType
  onChangeDayType: (next: DayType) => void
  onOpenQuickAdd: () => void
}

export function TodayTab({
  selectedDate,
  onSelectDate,
  dayType,
  onChangeDayType,
  onOpenQuickAdd,
}: TodayTabProps) {
  return (
    <div className="space-y-5">
      {/* Slim top header */}
      <header className="space-y-3 pt-1">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="truncate text-[17px] font-semibold tracking-tight text-[var(--text-primary)]">
                PlateLog
              </h1>
              <span
                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-muted)]"
                title="Database connected and ready"
              >
                <span
                  className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]"
                  aria-hidden="true"
                />
                Ready
              </span>
            </div>
            <p className="tabular-nums mt-0.5 text-xs text-[var(--text-secondary)]">
              {formatFriendlyDate(selectedDate)}
            </p>
          </div>

          {/* Compact Workout / Rest pill toggle */}
          <div
            role="group"
            aria-label="Day type"
            className="theme-transition inline-flex shrink-0 items-center rounded-full border border-[var(--border)] bg-[var(--surface)] p-0.5"
          >
            <button
              type="button"
              onClick={() => onChangeDayType('workout')}
              aria-pressed={dayType === 'workout'}
              className={`theme-transition inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium ${
                dayType === 'workout'
                  ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
              }`}
            >
              <Dumbbell className="h-3 w-3" />
              Workout
            </button>
            <button
              type="button"
              onClick={() => onChangeDayType('rest')}
              aria-pressed={dayType === 'rest'}
              className={`theme-transition inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium ${
                dayType === 'rest'
                  ? 'bg-[var(--surface-elevated)] text-[var(--text-primary)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
              }`}
            >
              <Leaf className="h-3 w-3" />
              Rest
            </button>
          </div>
        </div>

        {/* Compact 7-day dot strip */}
        <div className="theme-transition rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-1.5">
          <DayStrip selectedDate={selectedDate} onSelectDate={onSelectDate} />
        </div>
      </header>

      {/* Honest Phase 1 empty state — zero fake meal logs */}
      <section className="theme-transition rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-6">
        <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent-text)]">
          <Utensils className="h-5 w-5" />
        </div>
        <h2 className="mt-4 text-base font-semibold tracking-tight text-[var(--text-primary)]">
          No meals logged yet
        </h2>
        <p className="mt-1.5 text-sm leading-relaxed text-[var(--text-secondary)]">
          Your <span className="font-medium text-[var(--text-primary)]">{dayType}</span>{' '}
          day dashboard is ready. Auto macro targets, pre-filled meal plans, and
          Planned / Eaten logging land in Phase 2.
        </p>

        <div className="mt-5 flex items-center gap-3">
          <button
            type="button"
            onClick={onOpenQuickAdd}
            className="inline-flex items-center justify-center rounded-xl bg-[var(--surface-elevated)] border border-[var(--border)] px-4 py-2 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] active:scale-95"
          >
            Preview quick actions
          </button>
          <span className="tabular-nums text-[11px] text-[var(--text-muted)]">
            {selectedDate}
          </span>
        </div>
      </section>
    </div>
  )
}
