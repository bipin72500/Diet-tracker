import { meanOrNull, type DailyAggregate } from './analytics'
import { parseLocalDateKey } from './date'
import { formatGrams, formatKcal, safeNum } from './nutrition'
import type { DietEntry } from '../types/database'

export interface InsightItem {
  id: string
  title: string
  detail: string
  tone: 'neutral' | 'positive' | 'warn'
}

function isWeekendKey(dateKey: string): boolean {
  const day = parseLocalDateKey(dateKey).getDay()
  return day === 0 || day === 6
}

/**
 * Generates up to 4 high-signal, deterministic pattern insights from real logs.
 * Skips any insight lacking sufficient supporting days — never invents patterns.
 */
export function generateInsights(params: {
  completeDays: readonly DailyAggregate[]
  entries: readonly DietEntry[]
}): InsightItem[] {
  const { completeDays, entries } = params
  const insights: InsightItem[] = []

  // 1. Protein consistency
  const withProteinTarget = completeDays.filter(
    (d) => d.target && d.target.protein_g > 0,
  )
  if (withProteinTarget.length >= 3) {
    const hitCount = withProteinTarget.filter((d) => {
      const targetP = d.target?.protein_g ?? 0
      return d.eaten.protein_g >= targetP * 0.9
    }).length
    const pct = Math.round((hitCount / withProteinTarget.length) * 100)
    insights.push({
      id: 'protein-consistency',
      title: 'Protein consistency',
      detail: `Hit at least 90% of target on ${hitCount} of ${withProteinTarget.length} complete days (${pct}%).`,
      tone: pct >= 70 ? 'positive' : 'neutral',
    })
  }

  // 2. Weekday vs weekend drift
  const weekdayKcal = completeDays
    .filter((d) => !isWeekendKey(d.date))
    .map((d) => d.eaten.calories)
  const weekendKcal = completeDays
    .filter((d) => isWeekendKey(d.date))
    .map((d) => d.eaten.calories)
  if (weekdayKcal.length >= 3 && weekendKcal.length >= 2) {
    const wdAvg = meanOrNull(weekdayKcal) ?? 0
    const weAvg = meanOrNull(weekendKcal) ?? 0
    const diff = Math.round(weAvg - wdAvg)
    if (Math.abs(diff) >= 150) {
      insights.push({
        id: 'weekend-drift',
        title: 'Weekday vs weekend',
        detail: `Weekends average ${Math.abs(diff).toLocaleString('en-IN')} kcal ${
          diff > 0 ? 'higher' : 'lower'
        } than weekdays (${formatKcal(weAvg)} vs ${formatKcal(wdAvg)}).`,
        tone: Math.abs(diff) >= 350 ? 'warn' : 'neutral',
      })
    }
  }

  // 3. Workout vs Rest adherence
  const workoutDeltas = completeDays
    .filter((d) => d.dayType === 'workout' && d.target?.calories)
    .map((d) => d.eaten.calories - (d.target?.calories ?? 0))
  const restDeltas = completeDays
    .filter((d) => d.dayType === 'rest' && d.target?.calories)
    .map((d) => d.eaten.calories - (d.target?.calories ?? 0))
  if (workoutDeltas.length >= 2 && restDeltas.length >= 2) {
    const wAvg = Math.round(meanOrNull(workoutDeltas) ?? 0)
    const rAvg = Math.round(meanOrNull(restDeltas) ?? 0)
    const fmt = (n: number) => `${n >= 0 ? '+' : '−'}${Math.abs(n)}`
    insights.push({
      id: 'workout-rest-adherence',
      title: 'Workout vs Rest adherence',
      detail: `Average vs target: Workout ${fmt(wAvg)} kcal · Rest ${fmt(rAvg)} kcal.`,
      tone: 'neutral',
    })
  }

  // 4. Top protein contributors (grouped by recipe_id / food_id / normalized title)
  const eatenEntries = entries.filter((e) => e.is_eaten)
  if (eatenEntries.length >= 4) {
    const totals = new Map<string, { label: string; protein: number; calories: number }>()
    for (const e of eatenEntries) {
      const key = e.recipe_id
        ? `r:${e.recipe_id}`
        : e.food_id
          ? `f:${e.food_id}`
          : `t:${e.title.toLowerCase().trim()}`
      const prev = totals.get(key)
      const p = safeNum(e.nutrients.protein_g)
      const c = safeNum(e.nutrients.calories)
      if (prev) {
        prev.protein += p
        prev.calories += c
      } else {
        totals.set(key, { label: e.title, protein: p, calories: c })
      }
    }

    const topProtein = Array.from(totals.values())
      .filter((item) => item.protein > 0)
      .sort((a, b) => b.protein - a.protein)
      .slice(0, 3)

    if (topProtein.length >= 2) {
      insights.push({
        id: 'top-protein',
        title: 'Top protein sources',
        detail: topProtein
          .map((item) => `${item.label} (${formatGrams(item.protein)}g)`)
          .join(' · '),
        tone: 'positive',
      })
    }
  }

  // 5. Water & fiber logged signal
  if (insights.length < 4 && completeDays.length >= 3) {
    const waterDays = completeDays.filter((d) => d.waterMl > 0)
    const fiberAvg = meanOrNull(completeDays.map((d) => d.eaten.fiber_g))
    const parts: string[] = []
    if (waterDays.length >= 2) {
      const avgWater = Math.round(meanOrNull(waterDays.map((d) => d.waterMl)) ?? 0)
      parts.push(`Avg water ${avgWater.toLocaleString('en-IN')} ml (${waterDays.length} days)`)
    }
    if (fiberAvg !== null && fiberAvg > 0) {
      parts.push(`Fiber ${formatGrams(fiberAvg)}g/day`)
    }
    if (parts.length > 0) {
      insights.push({
        id: 'water-fiber',
        title: 'Hydration & fiber',
        detail: parts.join(' · '),
        tone: 'neutral',
      })
    }
  }

  return insights.slice(0, 4)
}
