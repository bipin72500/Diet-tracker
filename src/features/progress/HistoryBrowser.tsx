import { ChevronRight, Loader2, Search, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { DailyAggregate } from '../../lib/analytics'
import { searchHistory, type HistorySearchHit } from '../../lib/data'
import { formatFriendlyDate, getLocalDateKey } from '../../lib/date'
import { formatGrams, formatKcal } from '../../lib/nutrition'

interface HistoryBrowserProps {
  userId: string
  days: readonly DailyAggregate[]
  onOpenDate: (dateKey: string) => void
}

const PAGE_LIMIT = 30

export function HistoryBrowser({
  userId,
  days,
  onOpenDate,
}: HistoryBrowserProps) {
  const [query, setQuery] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const [hits, setHits] = useState<HistorySearchHit[]>([])
  const [offset, setOffset] = useState(0)
  const [hasMore, setHasMore] = useState(false)
  const [searching, setSearching] = useState(false)
  const [searchError, setSearchError] = useState<string | null>(null)

  const todayKey = getLocalDateKey()

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(query.trim())
      setOffset(0)
    }, 300)
    return () => window.clearTimeout(timer)
  }, [query])

  useEffect(() => {
    if (!debouncedQuery) return
    let active = true

    const run = async () => {
      setSearching(true)
      setSearchError(null)
      try {
        const res = await searchHistory({
          userId,
          query: debouncedQuery,
          offset,
          limit: PAGE_LIMIT,
        })
        if (!active) return
        setHits((prev) => (offset === 0 ? res.hits : [...prev, ...res.hits]))
        setHasMore(res.hasMore)
      } catch (err) {
        if (active) {
          setSearchError(
            err instanceof Error ? err.message : 'Unable to search history.',
          )
        }
      } finally {
        if (active) setSearching(false)
      }
    }

    const raf = window.requestAnimationFrame(() => {
      void run()
    })
    return () => {
      active = false
      window.cancelAnimationFrame(raf)
    }
  }, [debouncedQuery, offset, userId])

  const loggedDays = days
    .filter((d) => d.completeness !== 'missing' || d.bodyweightKg !== null || d.dailyNote)
    .slice()
    .reverse()

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold tracking-tight text-[var(--text-primary)]">
          History
        </h2>
        <span className="tabular-nums text-[11px] text-[var(--text-muted)]">
          {debouncedQuery ? 'Search results' : `${loggedDays.length} days`}
        </span>
      </div>

      {/* Debounced search bar */}
      <div className="relative">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search past meals, slots, or notes..."
          className="w-full rounded-2xl border border-[var(--border)] bg-[var(--surface)] py-2.5 pl-10 pr-9 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
        />
        {query && (
          <button
            type="button"
            onClick={() => {
              setQuery('')
              setDebouncedQuery('')
              setHits([])
              setHasMore(false)
            }}
            aria-label="Clear search"
            className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {debouncedQuery ? (
        <div className="space-y-2">
          {searchError && (
            <p className="rounded-xl bg-[var(--warn-soft)] px-3 py-2 text-xs text-[var(--warn)]">
              {searchError}
            </p>
          )}

          {searching && offset === 0 ? (
            <div className="flex items-center justify-center gap-2 rounded-2xl border border-[var(--border)] bg-[var(--surface)] py-6 text-xs text-[var(--text-muted)]">
              <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
              Searching...
            </div>
          ) : hits.length === 0 ? (
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 text-center text-xs text-[var(--text-muted)]">
              No past meals or notes match &ldquo;{debouncedQuery}&rdquo;.
            </div>
          ) : (
            <ul className="divide-y divide-[var(--border)] rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-3">
              {hits.map((hit) => (
                <li key={hit.id}>
                  <button
                    type="button"
                    onClick={() => onOpenDate(hit.log_date)}
                    className="flex w-full items-center justify-between gap-3 py-3 text-left hover:opacity-85"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                        {hit.title}
                      </p>
                      <p className="tabular-nums truncate text-[11px] text-[var(--text-muted)]">
                        {formatFriendlyDate(hit.log_date, todayKey)} · {hit.subtitle}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {hit.calories !== undefined && (
                        <span className="tabular-nums text-xs font-medium text-[var(--text-secondary)]">
                          {formatKcal(hit.calories)}
                        </span>
                      )}
                      <ChevronRight className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}

          {hasMore && (
            <button
              type="button"
              disabled={searching}
              onClick={() => setOffset((prev) => prev + PAGE_LIMIT)}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] py-2.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50"
            >
              {searching && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Load more
            </button>
          )}
        </div>
      ) : loggedDays.length === 0 ? (
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 text-center text-xs text-[var(--text-muted)]">
          No logged days in this window yet.
        </div>
      ) : (
        <ul className="divide-y divide-[var(--border)] rounded-3xl border border-[var(--border)] bg-[var(--surface)] px-4">
          {loggedDays.slice(0, 30).map((day) => (
            <li key={day.date}>
              <button
                type="button"
                onClick={() => onOpenDate(day.date)}
                className="flex w-full items-center justify-between gap-3 py-3 text-left hover:opacity-85"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="tabular-nums text-xs font-semibold text-[var(--text-primary)]">
                      {formatFriendlyDate(day.date, todayKey)}
                    </span>
                    <span className="rounded-full bg-[var(--surface-elevated)] px-2 py-0.5 text-[10px] font-medium capitalize text-[var(--text-secondary)]">
                      {day.dayType}
                    </span>
                    {day.completeness === 'partial' && (
                      <span className="rounded-full bg-[var(--warn-soft)] px-2 py-0.5 text-[10px] font-medium text-[var(--warn)]">
                        Partial
                      </span>
                    )}
                  </div>
                  <p className="tabular-nums mt-0.5 text-[11px] text-[var(--text-muted)]">
                    {day.eatenCount > 0
                      ? `${day.eatenCount} eaten · ${formatGrams(day.eaten.protein_g)}g P`
                      : 'No eaten items'}
                    {day.bodyweightKg !== null
                      ? ` · ${day.bodyweightKg.toFixed(1)} kg`
                      : ''}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <span className="tabular-nums text-xs font-semibold text-[var(--text-primary)]">
                    {day.eatenCount > 0 ? formatKcal(day.eaten.calories) : '—'}
                  </span>
                  <ChevronRight className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
