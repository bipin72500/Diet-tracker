import { getDayNumber, getLastNDaysKeys, getLocalDateKey, getWeekdayInitial } from '../lib/date'

interface DayStripProps {
  selectedDate: string
  onSelectDate: (dateKey: string) => void
  /** Optional map of dateKey -> has logged data (used in Phase 2+) */
  activeDots?: Record<string, boolean>
}

export function DayStrip({ selectedDate, onSelectDate, activeDots }: DayStripProps) {
  const todayKey = getLocalDateKey()
  const days = getLastNDaysKeys(7, todayKey)

  return (
    <div
      className="grid grid-cols-7 gap-1"
      role="tablist"
      aria-label="Last 7 days"
    >
      {days.map((dateKey) => {
        const isSelected = dateKey === selectedDate
        const isToday = dateKey === todayKey
        const hasActivity = Boolean(activeDots?.[dateKey])

        return (
          <button
            key={dateKey}
            type="button"
            role="tab"
            aria-selected={isSelected}
            aria-label={isToday ? `Today, ${dateKey}` : dateKey}
            onClick={() => onSelectDate(dateKey)}
            className={`theme-transition flex flex-col items-center gap-1 rounded-xl px-1 py-1.5 active:scale-95 ${
              isSelected
                ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)]/60'
            }`}
          >
            <span
              className={`text-[10px] font-medium uppercase tracking-wide ${
                isSelected ? 'text-[var(--accent-text)]' : 'text-[var(--text-muted)]'
              }`}
            >
              {getWeekdayInitial(dateKey)}
            </span>
            <span
              className={`tabular-nums text-[13px] font-semibold leading-none ${
                isSelected
                  ? 'text-[var(--accent-text)]'
                  : isToday
                    ? 'text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)]'
              }`}
            >
              {getDayNumber(dateKey)}
            </span>
            <span
              className={`h-1 w-1 rounded-full transition-colors ${
                hasActivity || isSelected
                  ? 'bg-[var(--accent)]'
                  : isToday
                    ? 'bg-[var(--text-muted)]'
                    : 'bg-transparent'
              }`}
              aria-hidden="true"
            />
          </button>
        )
      })}
    </div>
  )
}
