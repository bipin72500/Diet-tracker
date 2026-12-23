import {
  BookmarkPlus,
  Check,
  ChevronDown,
  Copy,
  MoreHorizontal,
  Plus,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { gentleHaptic, type MealSlotMeta } from '../../lib/meals'
import {
  formatEntrySubtitle,
  formatKcal,
  sumAllEntries,
  sumEatenEntries,
} from '../../lib/nutrition'
import type { DietEntry, MealSlot } from '../../types/database'

interface MealSlotCardProps {
  meta: MealSlotMeta
  entries: DietEntry[]
  yesterdayCount?: number
  expanded: boolean
  onToggleExpand: () => void
  onToggleEaten: (entry: DietEntry) => void
  onEditEntry: (entry: DietEntry) => void
  onAddToSlot: (slot: MealSlot) => void
  onCopySlotFromYesterday: (slot: MealSlot) => void
  onSaveSlotToDefaultPlan: (slot: MealSlot) => void
}

export function MealSlotCard({
  meta,
  entries,
  yesterdayCount = 0,
  expanded,
  onToggleExpand,
  onToggleEaten,
  onEditEntry,
  onAddToSlot,
  onCopySlotFromYesterday,
  onSaveSlotToDefaultPlan,
}: MealSlotCardProps) {
  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!menuOpen) return
    const handleOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false)
      }
    }
    document.addEventListener('mousedown', handleOutside)
    return () => document.removeEventListener('mousedown', handleOutside)
  }, [menuOpen])

  const eatenTotals = sumEatenEntries(entries)
  const plannedTotals = sumAllEntries(entries)
  const eatenCount = entries.filter((e) => e.is_eaten).length
  const allEaten = entries.length > 0 && eatenCount === entries.length

  return (
    <section
      className={`theme-transition rounded-3xl border border-[var(--border)] bg-[var(--surface)] ${
        allEaten && !expanded ? 'opacity-75' : ''
      }`}
    >
      {/* Header row */}
      <div className="flex items-center justify-between gap-2 px-4 py-3.5">
        <button
          type="button"
          onClick={onToggleExpand}
          aria-expanded={expanded}
          className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
        >
          <ChevronDown
            className={`h-4 w-4 shrink-0 text-[var(--text-muted)] transition-transform duration-200 ${
              expanded ? 'rotate-0' : '-rotate-90'
            }`}
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <h3 className="truncate text-[13px] font-semibold text-[var(--text-primary)]">
                {meta.label}
              </h3>
              {allEaten && (
                <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)]">
                  <Check className="h-2.5 w-2.5 stroke-[3]" />
                </span>
              )}
            </div>
            <p className="tabular-nums text-[11px] text-[var(--text-muted)]">
              {entries.length === 0
                ? 'Empty'
                : `${eatenCount}/${entries.length} eaten`}
              {entries.length > 0 && !allEaten && plannedTotals.calories > 0
                ? ` · ${formatKcal(plannedTotals.calories)} planned`
                : ''}
            </p>
          </div>
        </button>

        <div className="flex shrink-0 items-center gap-1.5">
          {entries.length === 0 && yesterdayCount > 0 && (
            <button
              type="button"
              onClick={() => onCopySlotFromYesterday(meta.id)}
              className="theme-transition inline-flex items-center gap-1 rounded-full border border-[var(--accent)]/35 bg-[var(--accent-soft)] px-2.5 py-1 text-[10px] font-medium text-[var(--accent-text)] hover:brightness-105 active:scale-95"
            >
              <Copy className="h-2.5 w-2.5" />
              Copy yesterday
            </button>
          )}
          {eatenTotals.calories > 0 && (
            <span className="tabular-nums text-xs font-semibold text-[var(--text-primary)]">
              {formatKcal(eatenTotals.calories)}
            </span>
          )}

          <button
            type="button"
            onClick={() => onAddToSlot(meta.id)}
            aria-label={`Add item to ${meta.label}`}
            className="theme-transition inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] active:scale-95"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>

          <div ref={menuRef} className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((prev) => !prev)}
              aria-label={`More actions for ${meta.label}`}
              aria-expanded={menuOpen}
              className="theme-transition inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)] active:scale-95"
            >
              <MoreHorizontal className="h-4 w-4" />
            </button>

            {menuOpen && (
              <div
                role="menu"
                className="theme-transition absolute right-0 top-8 z-20 w-52 rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-elevated)] p-1.5 shadow-xl"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false)
                    onCopySlotFromYesterday(meta.id)
                  }}
                  className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface)]"
                >
                  <Copy className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                  Copy from yesterday
                </button>
                <button
                  type="button"
                  role="menuitem"
                  disabled={entries.length === 0}
                  onClick={() => {
                    setMenuOpen(false)
                    onSaveSlotToDefaultPlan(meta.id)
                  }}
                  className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface)] disabled:opacity-40"
                >
                  <BookmarkPlus className="h-3.5 w-3.5 text-[var(--accent-text)]" />
                  Save meal to Default Plan
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Expandable item rows — strictly 3 clean elements per row */}
      {expanded && (
        <div className="border-t border-[var(--border)] px-2 pb-2 pt-1">
          {entries.length === 0 ? (
            <div className="flex items-center justify-center gap-2 py-2">
              <button
                type="button"
                onClick={() => onAddToSlot(meta.id)}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-2xl py-2.5 text-xs font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-subtle)] hover:text-[var(--text-secondary)]"
              >
                <Plus className="h-3.5 w-3.5" />
                Add item
              </button>
              {yesterdayCount > 0 && (
                <button
                  type="button"
                  onClick={() => onCopySlotFromYesterday(meta.id)}
                  className="inline-flex items-center gap-1 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 text-[11px] font-medium text-[var(--accent-text)] hover:border-[var(--accent)]/40"
                >
                  <Copy className="h-3 w-3" />
                  Copy yesterday ({yesterdayCount})
                </button>
              )}
            </div>
          ) : (
            <ul className="divide-y divide-[var(--border)]">
              {entries.map((entry) => (
                <li
                  key={entry.id}
                  className={`flex items-center gap-3 rounded-2xl px-2 py-2.5 transition-opacity duration-200 ${
                    entry.is_eaten ? 'opacity-100' : 'opacity-70'
                  }`}
                >
                  {/* Element 1: Tactile Planned / Eaten checkbox */}
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={entry.is_eaten}
                    aria-label={
                      entry.is_eaten
                        ? `Mark ${entry.title} as planned`
                        : `Mark ${entry.title} as eaten`
                    }
                    onClick={() => {
                      gentleHaptic(10)
                      onToggleEaten(entry)
                    }}
                    className={`theme-transition flex h-6 w-6 shrink-0 items-center justify-center rounded-full border active:scale-90 ${
                      entry.is_eaten
                        ? 'border-[var(--accent)] bg-[var(--accent)] text-[#062118]'
                        : 'border-[var(--border-strong)] bg-transparent text-transparent hover:border-[var(--accent)]/60'
                    }`}
                  >
                    <Check className="h-3.5 w-3.5 stroke-[3]" />
                  </button>

                  {/* Element 2 & 3: Title + subtitle (left), kcal (right) */}
                  <button
                    type="button"
                    onClick={() => onEditEntry(entry)}
                    className="flex min-w-0 flex-1 items-center justify-between gap-3 text-left"
                  >
                    <div className="min-w-0 flex-1">
                      <p
                        className={`truncate text-[13px] font-medium ${
                          entry.is_eaten
                            ? 'text-[var(--text-primary)]'
                            : 'text-[var(--text-secondary)]'
                        }`}
                      >
                        {entry.title}
                      </p>
                      <p className="tabular-nums truncate text-[11px] text-[var(--text-muted)]">
                        {formatEntrySubtitle(entry)}
                      </p>
                    </div>
                    <span
                      className={`tabular-nums shrink-0 text-[13px] font-semibold ${
                        entry.is_eaten
                          ? 'text-[var(--text-primary)]'
                          : 'text-[var(--text-muted)]'
                      }`}
                    >
                      {formatKcal(entry.nutrients.calories)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  )
}
