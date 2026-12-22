import { getLastNDaysKeys, getLocalDateKey, parseLocalDateKey } from './date'
import { addNutrients, EMPTY_NUTRIENTS, safeNum } from './nutrition'
import type {
  DayType,
  DietDailyLog,
  DietEntry,
  DietProfile,
  MacroTargets,
  NutrientValues,
} from '../types/database'

export type DayCompleteness = 'missing' | 'partial' | 'complete'

/** Base daily EMA smoothing factor (~15-day effective time constant). */
export const EMA_BASE_ALPHA = 0.12

export interface DailyAggregate {
  date: string
  dayType: DayType
  eatenCount: number
  totalEntryCount: number
  eaten: NutrientValues
  target: MacroTargets | null
  waterMl: number
  bodyweightKg: number | null
  trendWeightKg: number | null
  dailyNote: string | null
  completeness: DayCompleteness
}

export interface WeightPoint {
  date: string
  rawKg: number
  trendKg: number
}

export interface WeightSlopeResult {
  slopeKgPerWeek: number
  rSquared: number
  spanDays: number
  weighInCount: number
}

/** Exact whole calendar-day difference (toKey - fromKey) using local-noon DST-safe dates. */
export function daysBetweenKeys(fromKey: string, toKey: string): number {
  const from = parseLocalDateKey(fromKey).getTime()
  const to = parseLocalDateKey(toKey).getTime()
  return Math.round((to - from) / (1000 * 60 * 60 * 24))
}

/** Returns gap-aware EMA smoothing coefficient for `dt` elapsed calendar days. */
export function computeEffectiveAlpha(dtDays: number, baseAlpha = EMA_BASE_ALPHA): number {
  const safeDt = Math.max(1, dtDays)
  return 1 - Math.pow(1 - baseAlpha, safeDt)
}

/**
 * Classifies a day's log completeness to prevent forgotten evening logs
 * from poisoning averages or adaptive TDEE estimation.
 */
export function classifyDayCompleteness(params: {
  eatenCount: number
  eatenCalories: number
  targetCalories: number | null
}): DayCompleteness {
  const { eatenCount, eatenCalories, targetCalories } = params
  if (eatenCount <= 0) return 'missing'

  if (targetCalories !== null && targetCalories > 0) {
    if (eatenCalories < targetCalories * 0.45) return 'partial'
    if (targetCalories >= 1200 && eatenCount === 1 && eatenCalories < 350) {
      return 'partial'
    }
    return 'complete'
  }

  // Fallback when user has not set targets yet
  if (eatenCount >= 2 || eatenCalories >= 600) return 'complete'
  return 'partial'
}

/**
 * Computes time-gap-aware Exponential Moving Average trend weight strictly
 * across logged weigh-in points (never invents raw dots on unlogged days).
 */
export function computeEmaWeightSeries(
  weighIns: ReadonlyArray<{ date: string; kg: number }>,
  baseAlpha = EMA_BASE_ALPHA,
): WeightPoint[] {
  const valid = weighIns
    .filter((w) => Number.isFinite(w.kg) && w.kg >= 25 && w.kg <= 250)
    .slice()
    .sort((a, b) => a.date.localeCompare(b.date))

  if (valid.length === 0) return []

  const series: WeightPoint[] = []
  let prevTrend = valid[0].kg
  let prevDate = valid[0].date

  series.push({
    date: valid[0].date,
    rawKg: Number(valid[0].kg.toFixed(2)),
    trendKg: Number(prevTrend.toFixed(3)),
  })

  for (let i = 1; i < valid.length; i += 1) {
    const point = valid[i]
    const dt = Math.max(1, daysBetweenKeys(prevDate, point.date))
    const alpha = computeEffectiveAlpha(dt, baseAlpha)
    const nextTrend = alpha * point.kg + (1 - alpha) * prevTrend
    series.push({
      date: point.date,
      rawKg: Number(point.kg.toFixed(2)),
      trendKg: Number(nextTrend.toFixed(3)),
    })
    prevTrend = nextTrend
    prevDate = point.date
  }

  return series
}

/**
 * Computes Ordinary Least Squares (OLS) linear regression slope (kg/week)
 * over the EMA trend points within the recent window.
 * Requires >= 7 calendar days span and >= 4 weigh-ins.
 */
export function computeWeightSlope(
  series: readonly WeightPoint[],
  endDateKey?: string,
  maxWindowDays = 28,
): WeightSlopeResult | null {
  if (series.length < 4) return null
  const anchorEnd = endDateKey ?? series[series.length - 1].date
  const windowed = series.filter((pt) => {
    const age = daysBetweenKeys(pt.date, anchorEnd)
    return age >= 0 && age <= maxWindowDays
  })

  const usable = windowed.length >= 4 ? windowed : series
  if (usable.length < 4) return null

  const firstDate = usable[0].date
  const lastDate = usable[usable.length - 1].date
  const spanDays = daysBetweenKeys(firstDate, lastDate)
  if (spanDays < 7) return null

  const xs = usable.map((pt) => daysBetweenKeys(firstDate, pt.date))
  const ys = usable.map((pt) => pt.trendKg)
  const n = xs.length

  const meanX = xs.reduce((a, b) => a + b, 0) / n
  const meanY = ys.reduce((a, b) => a + b, 0) / n

  let num = 0
  let denX = 0
  let denY = 0
  for (let i = 0; i < n; i += 1) {
    const dx = xs[i] - meanX
    const dy = ys[i] - meanY
    num += dx * dy
    denX += dx * dx
    denY += dy * dy
  }

  if (denX === 0) return null
  const slopePerDay = num / denX
  const rSquared = denY === 0 ? 1 : Math.min(1, Math.max(0, (num * num) / (denX * denY)))

  return {
    slopeKgPerWeek: Number((slopePerDay * 7).toFixed(3)),
    rSquared: Number(rSquared.toFixed(3)),
    spanDays,
    weighInCount: n,
  }
}

export function getTargetForDayType(
  profile: DietProfile | null,
  dayType: DayType,
): MacroTargets | null {
  if (!profile) return null
  const t = dayType === 'rest' ? profile.rest_targets : profile.workout_targets
  if (!t || !safeNum(t.calories)) return null
  return {
    calories: safeNum(t.calories),
    protein_g: safeNum(t.protein_g),
    carbs_g: safeNum(t.carbs_g),
    fat_g: safeNum(t.fat_g),
    fiber_g: safeNum(t.fiber_g),
    water_ml: safeNum(t.water_ml),
  }
}

/**
 * Aggregates raw entries (`is_eaten === true` only for totals) and daily logs
 * into an ordered local-date series without ever zero-filling missing days.
 */
export function buildDailyAggregates(params: {
  entries: readonly DietEntry[]
  dailyLogs: readonly DietDailyLog[]
  profile: DietProfile | null
  windowDays: number
  endDateKey?: string
  /** Optional earlier weigh-ins outside window so EMA starts smoothly. */
  historicalWeighIns?: ReadonlyArray<{ date: string; kg: number }>
}): {
  days: DailyAggregate[]
  weightSeries: WeightPoint[]
  completeDays: DailyAggregate[]
  partialDays: DailyAggregate[]
  missingDays: DailyAggregate[]
} {
  const endKey = params.endDateKey ?? getLocalDateKey()
  const dateKeys = getLastNDaysKeys(params.windowDays, endKey)

  const logByDate = new Map<string, DietDailyLog>()
  for (const log of params.dailyLogs) {
    logByDate.set(log.log_date, log)
  }

  const entriesByDate = new Map<string, DietEntry[]>()
  for (const entry of params.entries) {
    const list = entriesByDate.get(entry.log_date)
    if (list) list.push(entry)
    else entriesByDate.set(entry.log_date, [entry])
  }

  // Build full EMA series including any earlier weigh-ins supplied
  const weighInMap = new Map<string, number>()
  for (const h of params.historicalWeighIns ?? []) {
    if (Number.isFinite(h.kg) && h.kg >= 25 && h.kg <= 250) {
      weighInMap.set(h.date, h.kg)
    }
  }
  for (const log of params.dailyLogs) {
    if (log.bodyweight_kg !== null && Number.isFinite(log.bodyweight_kg) && log.bodyweight_kg >= 25) {
      weighInMap.set(log.log_date, log.bodyweight_kg)
    }
  }

  const allWeighIns = Array.from(weighInMap.entries()).map(([date, kg]) => ({
    date,
    kg,
  }))
  const fullWeightSeries = computeEmaWeightSeries(allWeighIns)
  const trendByDate = new Map<string, number>()
  for (const pt of fullWeightSeries) {
    trendByDate.set(pt.date, pt.trendKg)
  }

  const days: DailyAggregate[] = dateKeys.map((date) => {
    const log = logByDate.get(date)
    const dayEntries = entriesByDate.get(date) ?? []
    const eatenEntries = dayEntries.filter((e) => e.is_eaten)
    const dayType: DayType = log?.day_type === 'rest' ? 'rest' : 'workout'
    const target = getTargetForDayType(params.profile, dayType)

    const eaten = eatenEntries.reduce<NutrientValues>(
      (acc, entry) => addNutrients(acc, entry.nutrients),
      { ...EMPTY_NUTRIENTS },
    )

    const completeness = classifyDayCompleteness({
      eatenCount: eatenEntries.length,
      eatenCalories: eaten.calories,
      targetCalories: target?.calories ?? null,
    })

    const rawBw =
      log?.bodyweight_kg !== null &&
      log?.bodyweight_kg !== undefined &&
      Number.isFinite(log.bodyweight_kg)
        ? Number(log.bodyweight_kg)
        : null

    return {
      date,
      dayType,
      eatenCount: eatenEntries.length,
      totalEntryCount: dayEntries.length,
      eaten,
      target,
      waterMl: log ? safeNum(log.water_ml) : 0,
      bodyweightKg: rawBw,
      trendWeightKg: trendByDate.get(date) ?? null,
      dailyNote: log?.daily_note ?? null,
      completeness,
    }
  })

  const startKey = dateKeys[0] ?? endKey
  const weightSeries = fullWeightSeries.filter(
    (pt) => pt.date >= startKey && pt.date <= endKey,
  )

  return {
    days,
    weightSeries,
    completeDays: days.filter((d) => d.completeness === 'complete'),
    partialDays: days.filter((d) => d.completeness === 'partial'),
    missingDays: days.filter((d) => d.completeness === 'missing'),
  }
}

/** Computes mean across finite numbers; returns null when list is empty (never 0). */
export function meanOrNull(values: readonly number[]): number | null {
  if (values.length === 0) return null
  const sum = values.reduce((a, b) => a + b, 0)
  return sum / values.length
}

/** Computes standard deviation across values (population SD). */
export function stdDev(values: readonly number[]): number {
  if (values.length <= 1) return 0
  const avg = values.reduce((a, b) => a + b, 0) / values.length
  const variance =
    values.reduce((acc, v) => acc + (v - avg) * (v - avg), 0) / values.length
  return Math.sqrt(variance)
}
