import {
  AlertCircle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Info,
  Loader2,
  RefreshCw,
  Sparkles,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import type { ToastState } from '../../components/UndoToast'
import {
  buildDailyAggregates,
  meanOrNull,
} from '../../lib/analytics'
import {
  buildTargetSuggestion,
  estimateAdaptiveTdee,
} from '../../lib/adaptiveEngine'
import {
  fetchDailyLogsInRange,
  fetchEarlierWeighIns,
  fetchEntriesInRange,
  upsertProfile,
} from '../../lib/data'
import { getLocalDateKey, shiftDateKey } from '../../lib/date'
import { generateInsights } from '../../lib/insights'
import { generateId } from '../../lib/meals'
import { formatGrams, formatKcal } from '../../lib/nutrition'
import type {
  DietDailyLog,
  DietEntry,
  DietProfile,
} from '../../types/database'
import { HistoryBrowser } from '../progress/HistoryBrowser'
import {
  BodyweightChart,
  IntakeMacroChart,
  type ChartMetric,
} from '../progress/ProgressCharts'
import { TdeeExplainSheet } from '../progress/TdeeExplainSheet'

type WindowDays = 7 | 30 | 90

interface ProgressTabProps {
  userId: string
  profile: DietProfile | null
  onProfileUpdated: (next: DietProfile) => void
  onOpenDateInToday: (dateKey: string) => void
  onShowToast: (toast: ToastState) => void
}

export function ProgressTab({
  userId,
  profile,
  onProfileUpdated,
  onOpenDateInToday,
  onShowToast,
}: ProgressTabProps) {
  const todayKey = getLocalDateKey()
  const [windowDays, setWindowDays] = useState<WindowDays>(30)
  const [chartMetric, setChartMetric] = useState<ChartMetric>('calories')
  const [reloadTick, setReloadTick] = useState(0)

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [entries, setEntries] = useState<DietEntry[]>([])
  const [dailyLogs, setDailyLogs] = useState<DietDailyLog[]>([])
  const [earlierWeighIns, setEarlierWeighIns] = useState<
    Array<{ date: string; kg: number }>
  >([])

  const [explainOpen, setExplainOpen] = useState(false)
  const [applyingAction, setApplyingAction] = useState<
    'apply' | 'snooze' | 'dismiss' | null
  >(null)

  useEffect(() => {
    let active = true
    const endDate = getLocalDateKey()
    const startDate = shiftDateKey(endDate, -(windowDays - 1))

    const run = async () => {
      setLoading(true)
      setError(null)
      try {
        const [entryRows, logRows, priorWeighIns] = await Promise.all([
          fetchEntriesInRange(userId, startDate, endDate),
          fetchDailyLogsInRange(userId, startDate, endDate),
          fetchEarlierWeighIns(userId, startDate, 60),
        ])
        if (!active) return
        setEntries(entryRows)
        setDailyLogs(logRows)
        setEarlierWeighIns(priorWeighIns)
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : 'Could not load progress data. Check connection.',
          )
        }
      } finally {
        if (active) setLoading(false)
      }
    }

    const raf = window.requestAnimationFrame(() => {
      void run()
    })

    return () => {
      active = false
      window.cancelAnimationFrame(raf)
    }
  }, [reloadTick, userId, windowDays])

  const aggregate = useMemo(
    () =>
      buildDailyAggregates({
        entries,
        dailyLogs,
        profile,
        windowDays,
        endDateKey: todayKey,
        historicalWeighIns: earlierWeighIns,
      }),
    [dailyLogs, earlierWeighIns, entries, profile, todayKey, windowDays],
  )

  const avgIntake = useMemo(
    () => meanOrNull(aggregate.completeDays.map((d) => d.eaten.calories)),
    [aggregate.completeDays],
  )
  const avgProtein = useMemo(
    () => meanOrNull(aggregate.completeDays.map((d) => d.eaten.protein_g)),
    [aggregate.completeDays],
  )
  const proteinHitRate = useMemo(() => {
    const withTarget = aggregate.completeDays.filter(
      (d) => d.target && d.target.protein_g > 0,
    )
    if (withTarget.length === 0) return null
    const hits = withTarget.filter(
      (d) => d.eaten.protein_g >= (d.target?.protein_g ?? 0) * 0.9,
    ).length
    return { hits, total: withTarget.length }
  }, [aggregate.completeDays])

  const estimate = useMemo(
    () =>
      estimateAdaptiveTdee({
        days: aggregate.days,
        weightSeries: aggregate.weightSeries,
        profile,
        endDateKey: todayKey,
      }),
    [aggregate.days, aggregate.weightSeries, profile, todayKey],
  )

  const suggestion = useMemo(
    () =>
      buildTargetSuggestion({
        estimate,
        profile,
        todayKey,
      }),
    [estimate, profile, todayKey],
  )

  const insights = useMemo(
    () =>
      generateInsights({
        completeDays: aggregate.completeDays,
        entries,
      }),
    [aggregate.completeDays, entries],
  )

  // Safely merge custom_measures.adaptive without wiping supplements or measures
  const updateProfileWithAdaptive = async (
    action: 'apply' | 'snooze' | 'dismiss',
  ) => {
    if (!profile || !suggestion || applyingAction) return
    setApplyingAction(action)
    try {
      const currentAdaptive = profile.custom_measures?.adaptive ?? {}
      const nextAdaptive =
        action === 'apply'
          ? {
              ...currentAdaptive,
              snoozed_until: null,
              dismissed_signature: null,
              last_applied_at: new Date().toISOString(),
              last_applied_delta_kcal: suggestion.deltaKcalPerDay,
            }
          : action === 'snooze'
            ? {
                ...currentAdaptive,
                snoozed_until: shiftDateKey(todayKey, 7),
              }
            : {
                ...currentAdaptive,
                dismissed_signature: suggestion.signature,
              }

      const saved = await upsertProfile({
        user_id: profile.user_id,
        age: profile.age,
        height_cm: profile.height_cm,
        weight_kg: profile.weight_kg,
        sex: profile.sex,
        activity_level: profile.activity_level,
        gym_days_per_week: profile.gym_days_per_week,
        goal: profile.goal,
        oil_style: profile.oil_style,
        workout_targets:
          action === 'apply' ? suggestion.suggestedWorkout : profile.workout_targets,
        rest_targets:
          action === 'apply' ? suggestion.suggestedRest : profile.rest_targets,
        manual_override:
          action === 'apply' ? false : Boolean(profile.manual_override),
        custom_measures: {
          ...(profile.custom_measures ?? {}),
          adaptive: nextAdaptive,
        },
      })
      onProfileUpdated(saved)
      onShowToast({
        id: generateId(),
        message:
          action === 'apply'
            ? 'Updated Workout & Rest targets'
            : action === 'snooze'
              ? 'Suggestion snoozed for 7 days'
              : 'Suggestion dismissed',
      })
    } catch {
      onShowToast({
        id: generateId(),
        message: 'Could not update profile right now.',
      })
    } finally {
      setApplyingAction(null)
    }
  }

  const buildingProgressPct = Math.min(
    100,
    Math.round(
      (Math.min(1, estimate.completeDays / 8) * 0.55 +
        Math.min(1, estimate.weighInCount / 5) * 0.45) *
        100,
    ),
  )

  return (
    <div className="space-y-4 pt-1">
      {/* Header + window switcher */}
      <header className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-[17px] font-semibold tracking-tight text-[var(--text-primary)]">
            Progress
          </h1>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            Honest trends · partial logs excluded
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Progress time window"
          className="theme-transition inline-flex items-center rounded-full border border-[var(--border)] bg-[var(--surface)] p-0.5"
        >
          {([7, 30, 90] as const).map((daysCount) => (
            <button
              key={daysCount}
              type="button"
              role="tab"
              aria-selected={windowDays === daysCount}
              onClick={() => setWindowDays(daysCount)}
              className={`tabular-nums rounded-full px-3 py-1 text-[11px] font-semibold transition-colors ${
                windowDays === daysCount
                  ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
              }`}
            >
              {daysCount}D
            </button>
          ))}
        </div>
      </header>

      {error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--warn)]/30 bg-[var(--warn-soft)] px-4 py-3 text-xs text-[var(--warn)]"
        >
          <span className="flex min-w-0 items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span className="truncate">{error}</span>
          </span>
          <button
            type="button"
            onClick={() => setReloadTick((t) => t + 1)}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[var(--surface)] px-2.5 py-1 font-semibold text-[var(--text-primary)]"
          >
            <RefreshCw className="h-3 w-3" />
            Retry
          </button>
        </div>
      )}

      {loading ? (
        <div className="animate-pulse space-y-4">
          <div className="grid grid-cols-2 gap-3">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-24 rounded-3xl border border-[var(--border)] bg-[var(--surface)]"
              />
            ))}
          </div>
          <div className="h-56 rounded-3xl border border-[var(--border)] bg-[var(--surface)]" />
          <div className="h-60 rounded-3xl border border-[var(--border)] bg-[var(--surface)]" />
        </div>
      ) : (
        <>
          {/* 2x2 Hero Metrics Grid */}
          <div className="grid grid-cols-2 gap-3">
            <div className="theme-transition rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-4">
              <p className="text-[11px] font-medium text-[var(--text-secondary)]">
                Avg intake
              </p>
              <p className="tabular-nums mt-1.5 text-xl font-semibold tracking-tight text-[var(--text-primary)]">
                {avgIntake !== null ? formatKcal(avgIntake) : '—'}
                {avgIntake !== null && (
                  <span className="ml-1 text-[11px] font-normal text-[var(--text-muted)]">
                    kcal
                  </span>
                )}
              </p>
              <p className="tabular-nums mt-1 text-[10px] text-[var(--text-muted)]">
                {aggregate.completeDays.length}/{windowDays} complete days
                {aggregate.partialDays.length > 0
                  ? ` · ${aggregate.partialDays.length} partial excl.`
                  : ''}
              </p>
            </div>

            <div className="theme-transition rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-4">
              <p className="text-[11px] font-medium text-[var(--text-secondary)]">
                Avg protein
              </p>
              <p className="tabular-nums mt-1.5 text-xl font-semibold tracking-tight text-[var(--text-primary)]">
                {avgProtein !== null ? `${formatGrams(avgProtein)}g` : '—'}
              </p>
              <p className="tabular-nums mt-1 flex items-center gap-1 text-[10px] text-[var(--text-muted)]">
                {proteinHitRate ? (
                  <>
                    <span
                      className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]"
                      aria-hidden="true"
                    />
                    {proteinHitRate.hits}/{proteinHitRate.total} days ≥90%
                  </>
                ) : (
                  'Set target in Profile'
                )}
              </p>
            </div>

            <div className="theme-transition rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-4">
              <p className="text-[11px] font-medium text-[var(--text-secondary)]">
                Trend weight
              </p>
              <p className="tabular-nums mt-1.5 text-xl font-semibold tracking-tight text-[var(--text-primary)]">
                {estimate.latestTrendKg !== null
                  ? `${estimate.latestTrendKg.toFixed(1)}`
                  : '—'}
                {estimate.latestTrendKg !== null && (
                  <span className="ml-1 text-[11px] font-normal text-[var(--text-muted)]">
                    kg
                  </span>
                )}
              </p>
              <p className="tabular-nums mt-1 flex items-center gap-1 text-[10px] text-[var(--text-muted)]">
                {estimate.slopeKgPerWeek !== null ? (
                  <>
                    {estimate.slopeKgPerWeek > 0.05 ? (
                      <ArrowUpRight className="h-3 w-3 text-[var(--accent-text)]" />
                    ) : estimate.slopeKgPerWeek < -0.05 ? (
                      <ArrowDownRight className="h-3 w-3 text-[var(--accent-text)]" />
                    ) : (
                      <ArrowRight className="h-3 w-3 text-[var(--text-muted)]" />
                    )}
                    {estimate.slopeKgPerWeek > 0 ? '+' : ''}
                    {estimate.slopeKgPerWeek.toFixed(2)} kg/wk
                  </>
                ) : (
                  'Need 4+ weigh-ins'
                )}
              </p>
            </div>

            <button
              type="button"
              onClick={() => setExplainOpen(true)}
              className="theme-transition rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-4 text-left hover:border-[var(--border-strong)] active:scale-[0.99]"
            >
              <div className="flex items-center justify-between gap-1">
                <p className="text-[11px] font-medium text-[var(--text-secondary)]">
                  Est. maint.
                </p>
                <Info className="h-3 w-3 text-[var(--text-muted)]" />
              </div>
              <p className="tabular-nums mt-1.5 text-xl font-semibold tracking-tight text-[var(--text-primary)]">
                {formatKcal(estimate.estimatedTdee)}
              </p>
              <span
                className={`mt-1 inline-block rounded-full px-2 py-0.5 text-[10px] font-medium ${
                  estimate.status === 'ready'
                    ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                    : 'bg-[var(--surface-elevated)] text-[var(--text-muted)]'
                }`}
              >
                {estimate.confidenceLabel}
              </span>
            </button>
          </div>

          {/* Conditional Adaptive Target Card */}
          {estimate.status === 'building' ? (
            <div className="theme-transition rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="font-medium text-[var(--text-secondary)]">
                  Learning your baseline
                </span>
                <span className="tabular-nums text-[var(--text-muted)]">
                  {Math.min(8, estimate.completeDays)}/8 complete ·{' '}
                  {Math.min(5, estimate.weighInCount)}/5 weigh-ins
                </span>
              </div>
              <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-[var(--border-strong)]">
                <div
                  className="h-full rounded-full bg-[var(--accent)] transition-all duration-300"
                  style={{ width: `${buildingProgressPct}%` }}
                />
              </div>
            </div>
          ) : suggestion ? (
            <section className="theme-transition rounded-3xl border border-[var(--accent)]/30 bg-[var(--surface)] p-5">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent-text)]">
                    <Sparkles className="h-3.5 w-3.5" />
                  </span>
                  <div>
                    <h2 className="text-xs font-semibold text-[var(--text-primary)]">
                      Adaptive target suggestion
                    </h2>
                    <p className="tabular-nums text-[10px] text-[var(--text-muted)]">
                      Target pace: {suggestion.targetPaceLabel}
                      {suggestion.manualOverrideActive ? ' · Manual override active' : ''}
                    </p>
                  </div>
                </div>
              </div>

              <p className="mt-3 text-xs leading-relaxed text-[var(--text-secondary)]">
                {suggestion.rationale}
              </p>

              <div className="mt-3 space-y-2 rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)] p-3 text-[11px]">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-[var(--text-secondary)]">
                    Workout day
                  </span>
                  <span className="tabular-nums text-[var(--text-primary)]">
                    {formatKcal(suggestion.currentWorkout.calories)} →{' '}
                    <strong className="text-[var(--accent-text)]">
                      {formatKcal(suggestion.suggestedWorkout.calories)} kcal
                    </strong>
                    <span className="ml-1.5 text-[10px] text-[var(--text-muted)]">
                      (P {suggestion.suggestedWorkout.protein_g} · C{' '}
                      {suggestion.suggestedWorkout.carbs_g} · F{' '}
                      {suggestion.suggestedWorkout.fat_g})
                    </span>
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="font-medium text-[var(--text-secondary)]">
                    Rest day
                  </span>
                  <span className="tabular-nums text-[var(--text-primary)]">
                    {formatKcal(suggestion.currentRest.calories)} →{' '}
                    <strong className="text-[var(--accent-text)]">
                      {formatKcal(suggestion.suggestedRest.calories)} kcal
                    </strong>
                    <span className="ml-1.5 text-[10px] text-[var(--text-muted)]">
                      (P {suggestion.suggestedRest.protein_g} · C{' '}
                      {suggestion.suggestedRest.carbs_g} · F{' '}
                      {suggestion.suggestedRest.fat_g})
                    </span>
                  </span>
                </div>
              </div>

              <div className="mt-3.5 flex items-center gap-2">
                <button
                  type="button"
                  disabled={Boolean(applyingAction)}
                  onClick={() => {
                    void updateProfileWithAdaptive('apply')
                  }}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[var(--accent)] px-3 py-2 text-xs font-semibold text-[#062118] active:scale-95 disabled:opacity-50"
                >
                  {applyingAction === 'apply' && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  )}
                  Apply targets
                </button>
                <button
                  type="button"
                  disabled={Boolean(applyingAction)}
                  onClick={() => {
                    void updateProfileWithAdaptive('snooze')
                  }}
                  className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50"
                >
                  Snooze 7d
                </button>
                <button
                  type="button"
                  disabled={Boolean(applyingAction)}
                  onClick={() => {
                    void updateProfileWithAdaptive('dismiss')
                  }}
                  className="rounded-xl px-2.5 py-2 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] disabled:opacity-50"
                >
                  Dismiss
                </button>
              </div>
            </section>
          ) : null}

          {/* Bodyweight dual-line chart */}
          <section className="theme-transition rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5">
            <div className="mb-3 flex items-baseline justify-between gap-2">
              <h2 className="text-sm font-semibold tracking-tight text-[var(--text-primary)]">
                Bodyweight trend
              </h2>
              <span className="text-[10px] text-[var(--text-muted)]">
                Dots: scale · Line: EMA
              </span>
            </div>
            <BodyweightChart days={aggregate.days} />
          </section>

          {/* Intake & Macro consistency chart */}
          <section className="theme-transition rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5">
            <div className="mb-3 flex items-baseline justify-between gap-2">
              <h2 className="text-sm font-semibold tracking-tight text-[var(--text-primary)]">
                Intake consistency
              </h2>
              <span className="text-[10px] text-[var(--text-muted)]">
                Dashed: daily target
              </span>
            </div>
            <IntakeMacroChart
              days={aggregate.days}
              metric={chartMetric}
              onChangeMetric={setChartMetric}
            />
          </section>

          {/* Smart Insights Strip (zero filler) */}
          {insights.length > 0 && (
            <section className="space-y-2">
              <h2 className="text-sm font-semibold tracking-tight text-[var(--text-primary)]">
                Patterns
              </h2>
              <div className="space-y-2">
                {insights.map((item) => (
                  <div
                    key={item.id}
                    className="theme-transition flex items-start gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3"
                  >
                    <span
                      className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                        item.tone === 'positive'
                          ? 'bg-[var(--accent)]'
                          : item.tone === 'warn'
                            ? 'bg-[var(--warn)]'
                            : 'bg-[var(--text-muted)]'
                      }`}
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[var(--text-primary)]">
                        {item.title}
                      </p>
                      <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                        {item.detail}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* History Search & Day Log Browser */}
          <HistoryBrowser
            userId={userId}
            days={aggregate.days}
            onOpenDate={onOpenDateInToday}
          />

          <TdeeExplainSheet
            open={explainOpen}
            estimate={estimate}
            onClose={() => setExplainOpen(false)}
          />
        </>
      )}
    </div>
  )
}
