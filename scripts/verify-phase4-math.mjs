/**
 * Deterministic self-check for Phase 4 math, EMA weight, adaptive TDEE,
 * under-18 safety bounds, deadband suppression, and RFC-4180 CSV escaping.
 *
 * Run with: node --experimental-strip-types scripts/verify-phase4-math.mjs
 * (or compiled via esbuild / node).
 */
import assert from 'node:assert/strict'
import {
  buildDailyAggregates,
  classifyDayCompleteness,
  computeEffectiveAlpha,
  computeEmaWeightSeries,
  meanOrNull,
} from '../src/lib/analytics.ts'
import {
  buildTargetSuggestion,
  estimateAdaptiveTdee,
} from '../src/lib/adaptiveEngine.ts'
import { shiftDateKey } from '../src/lib/date.ts'
import { escapeCsvCell } from '../src/lib/exportData.ts'

const END_DATE = '2026-12-20'

// 1. Missing days never reduce averages / zero-fill
{
  const logs = [
    { id: '1', user_id: 'u', log_date: END_DATE, day_type: 'workout', water_ml: 2500, bodyweight_kg: 70, supplements_done: {}, daily_note: null, updated_at: '' },
    { id: '2', user_id: 'u', log_date: shiftDateKey(END_DATE, -2), day_type: 'rest', water_ml: 2000, bodyweight_kg: null, supplements_done: {}, daily_note: null, updated_at: '' },
  ]
  const entries = [
    { id: 'e1', user_id: 'u', log_date: END_DATE, meal_slot: 'lunch', food_id: null, recipe_id: null, title: 'Meal A', quantity: 1, unit: 'serving', grams_equiv: null, is_eaten: true, is_outside: false, auto_oil_tsp: null, source_tag: 'manual', nutrients: { calories: 2200, protein_g: 140, carbs_g: 240, fat_g: 70, fiber_g: 30 }, sort_order: 0, created_at: '', updated_at: '' },
    { id: 'e2', user_id: 'u', log_date: shiftDateKey(END_DATE, -2), meal_slot: 'lunch', food_id: null, recipe_id: null, title: 'Meal B', quantity: 1, unit: 'serving', grams_equiv: null, is_eaten: true, is_outside: false, auto_oil_tsp: null, source_tag: 'manual', nutrients: { calories: 2000, protein_g: 130, carbs_g: 210, fat_g: 65, fiber_g: 28 }, sort_order: 0, created_at: '', updated_at: '' },
  ]
  const res = buildDailyAggregates({ entries, dailyLogs: logs, profile: null, windowDays: 7, endDateKey: END_DATE })
  assert.equal(res.completeDays.length, 2)
  assert.equal(res.missingDays.length, 5)
  assert.equal(meanOrNull(res.completeDays.map((d) => d.eaten.calories)), 2100)
  console.log('PASS 1: Missing days never zero-fill or drag averages down')
}

// 2. Single forgotten 300 kcal partial day does not poison averages or TDEE
{
  assert.equal(classifyDayCompleteness({ eatenCount: 1, eatenCalories: 300, targetCalories: 2200 }), 'partial')
  assert.equal(classifyDayCompleteness({ eatenCount: 3, eatenCalories: 800, targetCalories: 2200 }), 'partial')
  assert.equal(classifyDayCompleteness({ eatenCount: 3, eatenCalories: 1950, targetCalories: 2200 }), 'complete')

  const entries = []
  const logs = []
  const profile = {
    user_id: 'u', age: 25, height_cm: 175, weight_kg: 72, sex: 'male',
    activity_level: 'moderate', gym_days_per_week: 4, goal: 'maintain', oil_style: 'normal',
    workout_targets: { calories: 2300, protein_g: 140, carbs_g: 260, fat_g: 70, fiber_g: 32, water_ml: 3000 },
    rest_targets: { calories: 2100, protein_g: 140, carbs_g: 215, fat_g: 70, fiber_g: 30, water_ml: 2500 },
    manual_override: false, custom_measures: {}, updated_at: '',
  }

  for (let i = 15; i >= 0; i -= 1) {
    const d = shiftDateKey(END_DATE, -i)
    logs.push({ id: `l${i}`, user_id: 'u', log_date: d, day_type: i % 2 === 0 ? 'workout' : 'rest', water_ml: 2500, bodyweight_kg: 72.0, supplements_done: {}, daily_note: null, updated_at: '' })
    const isPartial = i === 3
    entries.push({
      id: `p${i}`, user_id: 'u', log_date: d, meal_slot: 'lunch', food_id: null, recipe_id: null,
      title: isPartial ? 'Banana' : 'Full day', quantity: 1, unit: 'serving', grams_equiv: null,
      is_eaten: true, is_outside: false, auto_oil_tsp: null, source_tag: 'manual',
      nutrients: { calories: isPartial ? 300 : 2200, protein_g: isPartial ? 3 : 140, carbs_g: 200, fat_g: 65, fiber_g: 28 },
      sort_order: 0, created_at: '', updated_at: '',
    })
  }
  const agg = buildDailyAggregates({ entries, dailyLogs: logs, profile, windowDays: 21, endDateKey: END_DATE })
  assert.equal(agg.partialDays.length, 1)
  assert.equal(agg.completeDays.length, 15)
  const est = estimateAdaptiveTdee({ days: agg.days, weightSeries: agg.weightSeries, profile, endDateKey: END_DATE })
  assert.equal(est.avgCompleteIntakeKcal, 2200)
  console.log('PASS 2: Single forgotten 300 kcal partial day excluded from avg & TDEE')
}

// 3. Water-weight spike (+1.2 kg for 1 day then back) moves EMA by < 0.25 kg
{
  const weighIns = [
    { date: shiftDateKey(END_DATE, -4), kg: 70.0 },
    { date: shiftDateKey(END_DATE, -3), kg: 70.0 },
    { date: shiftDateKey(END_DATE, -2), kg: 71.2 }, // spike!
    { date: shiftDateKey(END_DATE, -1), kg: 70.0 },
    { date: END_DATE, kg: 70.0 },
  ]
  const series = computeEmaWeightSeries(weighIns)
  const maxMove = Math.max(...series.map((pt) => Math.abs(pt.trendKg - 70.0)))
  assert.ok(maxMove < 0.25, `Expected spike impact < 0.25 kg, got ${maxMove}`)
  console.log(`PASS 3: +1.2 kg water spike moved EMA by only ${maxMove.toFixed(3)} kg (< 0.25 kg)`)
}

// 4. Skipped weigh-in gap scales effectiveAlpha accurately
{
  const a1 = computeEffectiveAlpha(1, 0.12)
  const a5 = computeEffectiveAlpha(5, 0.12)
  const expected5 = 1 - Math.pow(0.88, 5)
  assert.ok(Math.abs(a1 - 0.12) < 1e-9)
  assert.ok(Math.abs(a5 - expected5) < 1e-9)
  assert.ok(a5 > a1)
  console.log(`PASS 4: Gap-aware alpha scales cleanly (dt=1 -> ${a1.toFixed(4)}, dt=5 -> ${a5.toFixed(4)})`)
}

// 5. Under-18 profile keeps deficit conservative
{
  const profile = {
    user_id: 'u', age: 16, height_cm: 170, weight_kg: 68, sex: 'male',
    activity_level: 'moderate', gym_days_per_week: 4, goal: 'fat_loss', oil_style: 'normal',
    workout_targets: { calories: 2500, protein_g: 120, carbs_g: 320, fat_g: 75, fiber_g: 34, water_ml: 3000 },
    rest_targets: { calories: 2300, protein_g: 120, carbs_g: 270, fat_g: 75, fiber_g: 32, water_ml: 2500 },
    manual_override: false, custom_measures: {}, updated_at: '',
  }
  const fakeEst = {
    status: 'ready', estimatedTdee: 2400, priorTdee: 2400, rawTdee: 2400,
    confidenceScore: 0.85, confidenceLabel: 'High', blendWeight: 0.72,
    completeDays: 14, weighInCount: 10, spanDays: 20,
    avgCompleteIntakeKcal: 2400, slopeKgPerWeek: 0.0, latestTrendKg: 68,
    missingToReady: { completeDaysNeeded: 0, weighInsNeeded: 0, spanDaysNeeded: 0 },
  }
  const sug = buildTargetSuggestion({ estimate: fakeEst, profile, todayKey: END_DATE })
  assert.ok(sug !== null)
  assert.equal(sug.under18SafeMode, true)
  assert.ok(sug.deltaKcalPerDay >= -125, `Expected conservative cut >= -125 kcal, got ${sug.deltaKcalPerDay}`)
  console.log(`PASS 5: Under-18 safety bound capped step at ${sug.deltaKcalPerDay} kcal/day`)
}

// 6. Deadband suppresses tiny < 75 kcal noise nudges
{
  const profile = {
    user_id: 'u', age: 26, height_cm: 175, weight_kg: 70, sex: 'male',
    activity_level: 'moderate', gym_days_per_week: 4, goal: 'maintain', oil_style: 'normal',
    workout_targets: { calories: 2420, protein_g: 135, carbs_g: 280, fat_g: 70, fiber_g: 32, water_ml: 3000 },
    rest_targets: { calories: 2220, protein_g: 135, carbs_g: 230, fat_g: 70, fiber_g: 30, water_ml: 2500 },
    manual_override: false, custom_measures: {}, updated_at: '',
  }
  const est = {
    status: 'ready', estimatedTdee: 2360, priorTdee: 2320, rawTdee: 2370,
    confidenceScore: 0.8, confidenceLabel: 'High', blendWeight: 0.68,
    completeDays: 14, weighInCount: 10, spanDays: 18,
    avgCompleteIntakeKcal: 2360, slopeKgPerWeek: 0.0, latestTrendKg: 70,
    missingToReady: { completeDaysNeeded: 0, weighInsNeeded: 0, spanDaysNeeded: 0 },
  }
  const sug = buildTargetSuggestion({ estimate: est, profile, todayKey: END_DATE })
  assert.equal(sug, null)
  console.log('PASS 6: Deadband suppressed tiny < 75 kcal noise adjustment')
}

// 7. RFC-4180 CSV escaping handles commas, quotes, and newlines
{
  assert.equal(escapeCsvCell('Paneer, Tikka'), '"Paneer, Tikka"')
  assert.equal(escapeCsvCell('Say "hi"'), '"Say ""hi"""')
  assert.equal(escapeCsvCell('Line 1\nLine 2'), '"Line 1\nLine 2"')
  assert.equal(escapeCsvCell('Simple'), 'Simple')
  assert.equal(escapeCsvCell(null), '')
  console.log('PASS 7: RFC-4180 CSV escaping handles commas, quotes, and newlines')
}

console.log('\nAll 7 Phase 4 math & export checks passed!')
