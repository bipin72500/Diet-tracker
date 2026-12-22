import {
  computeWeightSlope,
  daysBetweenKeys,
  meanOrNull,
  stdDev,
  type DailyAggregate,
  type WeightPoint,
} from './analytics'
import { safeNum } from './nutrition'
import {
  calculateTargets,
  normalizeActivityLevel,
  normalizeGoal,
  normalizeOilStyle,
  normalizeSex,
} from './targets'
import type { DietProfile, Goal, MacroTargets } from '../types/database'

/**
 * Approximate mixed-tissue energy-density constant (kcal per kg body-weight change).
 * Used as a practical physiological smoothing baseline — always labeled as an estimate.
 */
export const KCAL_PER_KG_APPROX = 7700

/** Adjustments smaller than this noise floor are suppressed (anti-nagging deadband). */
export const DEADBAND_KCAL = 75

export type ConfidenceLabel = 'Building' | 'Low' | 'Moderate' | 'High'

export interface AdaptiveTdeeEstimate {
  status: 'building' | 'ready'
  estimatedTdee: number
  priorTdee: number
  rawTdee: number | null
  confidenceScore: number
  confidenceLabel: ConfidenceLabel
  blendWeight: number
  completeDays: number
  weighInCount: number
  spanDays: number
  avgCompleteIntakeKcal: number | null
  slopeKgPerWeek: number | null
  latestTrendKg: number | null
  missingToReady: {
    completeDaysNeeded: number
    weighInsNeeded: number
    spanDaysNeeded: number
  }
}

export interface TargetSuggestion {
  signature: string
  deltaKcalPerDay: number
  currentWorkout: MacroTargets
  currentRest: MacroTargets
  suggestedWorkout: MacroTargets
  suggestedRest: MacroTargets
  rationale: string
  targetPaceLabel: string
  manualOverrideActive: boolean
  under18SafeMode: boolean
}

const clamp = (val: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, val))

const roundTo = (val: number, step: number): number =>
  Math.round(val / step) * step

function computePriorTdee(
  profile: DietProfile | null,
  completeDays: readonly DailyAggregate[],
): number {
  if (
    profile?.workout_targets?.calories &&
    profile?.rest_targets?.calories
  ) {
    const wCount = completeDays.filter((d) => d.dayType === 'workout').length
    const rCount = completeDays.filter((d) => d.dayType === 'rest').length
    const total = wCount + rCount
    const workoutRatio = total > 0 ? wCount / total : 0.55
    const blendedTarget =
      workoutRatio * safeNum(profile.workout_targets.calories) +
      (1 - workoutRatio) * safeNum(profile.rest_targets.calories)

    // Back-solve approximate prior maintenance from goal target
    const goal = normalizeGoal(profile.goal)
    if (goal === 'fat_loss') return Math.round(blendedTarget + 300)
    if (goal === 'lean_gain') return Math.round(blendedTarget - 220)
    return Math.round(blendedTarget)
  }

  if (profile?.age && profile?.height_cm && profile?.weight_kg) {
    const calc = calculateTargets({
      age: profile.age,
      height_cm: profile.height_cm,
      weight_kg: profile.weight_kg,
      sex: normalizeSex(profile.sex),
      activity_level: normalizeActivityLevel(profile.activity_level),
      gym_days_per_week: profile.gym_days_per_week ?? 3,
      goal: normalizeGoal(profile.goal),
      oil_style: normalizeOilStyle(profile.oil_style),
    })
    return calc.tdee
  }

  return 2100
}

function scoreToLabel(score: number, isReady: boolean): ConfidenceLabel {
  if (!isReady) return 'Building'
  if (score >= 0.72) return 'High'
  if (score >= 0.45) return 'Moderate'
  return 'Low'
}

/**
 * Bayesian shrinkage-blended adaptive TDEE estimator.
 * Uses a rolling 21–28 day window of `complete` intake days paired with EMA weight slope.
 */
export function estimateAdaptiveTdee(params: {
  days: readonly DailyAggregate[]
  weightSeries: readonly WeightPoint[]
  profile: DietProfile | null
  endDateKey?: string
}): AdaptiveTdeeEstimate {
  const { days, weightSeries, profile } = params
  const endDate =
    params.endDateKey ??
    (days.length > 0 ? days[days.length - 1].date : weightSeries[weightSeries.length - 1]?.date)

  // Focus adaptive TDEE on the most recent 28 days for responsiveness & stability
  const recentDays = endDate
    ? days.filter((d) => {
        const age = daysBetweenKeys(d.date, endDate)
        return age >= 0 && age <= 28
      })
    : days

  const completeDays = recentDays.filter((d) => d.completeness === 'complete')
  const avgCompleteIntakeKcal = meanOrNull(completeDays.map((d) => d.eaten.calories))
  const priorTdee = computePriorTdee(profile, completeDays)

  const slope = computeWeightSlope(weightSeries, endDate, 28)
  const latestTrendKg =
    weightSeries.length > 0 ? weightSeries[weightSeries.length - 1].trendKg : null

  const recentWeighIns = endDate
    ? weightSeries.filter((pt) => {
        const age = daysBetweenKeys(pt.date, endDate)
        return age >= 0 && age <= 28
      })
    : weightSeries

  const spanDays =
    recentWeighIns.length >= 2
      ? daysBetweenKeys(
          recentWeighIns[0].date,
          recentWeighIns[recentWeighIns.length - 1].date,
        )
      : 0

  const missingToReady = {
    completeDaysNeeded: Math.max(0, 8 - completeDays.length),
    weighInsNeeded: Math.max(0, 5 - recentWeighIns.length),
    spanDaysNeeded: Math.max(0, 10 - spanDays),
  }

  const isReady =
    missingToReady.completeDaysNeeded === 0 &&
    missingToReady.weighInsNeeded === 0 &&
    missingToReady.spanDaysNeeded === 0 &&
    avgCompleteIntakeKcal !== null &&
    slope !== null

  if (!isReady || avgCompleteIntakeKcal === null || slope === null) {
    return {
      status: 'building',
      estimatedTdee: priorTdee,
      priorTdee,
      rawTdee: null,
      confidenceScore: Number(
        clamp(
          ((completeDays.length / 8) * 0.45 +
            (recentWeighIns.length / 5) * 0.35 +
            (spanDays / 10) * 0.2) *
            0.35,
          0,
          0.35,
        ).toFixed(2),
      ),
      confidenceLabel: 'Building',
      blendWeight: 0,
      completeDays: completeDays.length,
      weighInCount: recentWeighIns.length,
      spanDays,
      avgCompleteIntakeKcal:
        avgCompleteIntakeKcal !== null ? Math.round(avgCompleteIntakeKcal) : null,
      slopeKgPerWeek: slope?.slopeKgPerWeek ?? null,
      latestTrendKg: latestTrendKg !== null ? Number(latestTrendKg.toFixed(2)) : null,
      missingToReady,
    }
  }

  const rawTdee =
    avgCompleteIntakeKcal - (slope.slopeKgPerWeek * KCAL_PER_KG_APPROX) / 7

  // 3-gate confidence score (0..1)
  const intakeScore = clamp(completeDays.length / 14, 0, 1)
  const weighInScore =
    clamp(recentWeighIns.length / 10, 0, 1) * 0.65 +
    clamp(spanDays / 14, 0, 1) * 0.35

  const intakeCv =
    avgCompleteIntakeKcal > 0
      ? stdDev(completeDays.map((d) => d.eaten.calories)) / avgCompleteIntakeKcal
      : 0
  let volatilityFactor = 1.0
  if (intakeCv > 0.35) volatilityFactor *= 0.65
  else if (intakeCv > 0.25) volatilityFactor *= 0.85

  if (rawTdee < priorTdee * 0.65 || rawTdee > priorTdee * 1.45) {
    volatilityFactor *= 0.45
  }

  const confidenceScore = Number(
    clamp((intakeScore * 0.5 + weighInScore * 0.5) * volatilityFactor, 0.1, 1).toFixed(2),
  )

  const blendWeight = Number((confidenceScore * 0.85).toFixed(2))
  const clampedObserved = clamp(rawTdee, priorTdee - 600, priorTdee + 600)
  const blendedTdee = Math.round(
    (1 - blendWeight) * priorTdee + blendWeight * clampedObserved,
  )

  return {
    status: 'ready',
    estimatedTdee: roundTo(blendedTdee, 10),
    priorTdee: Math.round(priorTdee),
    rawTdee: Math.round(rawTdee),
    confidenceScore,
    confidenceLabel: scoreToLabel(confidenceScore, true),
    blendWeight,
    completeDays: completeDays.length,
    weighInCount: recentWeighIns.length,
    spanDays,
    avgCompleteIntakeKcal: Math.round(avgCompleteIntakeKcal),
    slopeKgPerWeek: slope.slopeKgPerWeek,
    latestTrendKg: latestTrendKg !== null ? Number(latestTrendKg.toFixed(2)) : null,
    missingToReady,
  }
}

function getGoalPaceBandPctPerWeek(goal: Goal): [number, number] {
  if (goal === 'lean_gain') return [0.15, 0.35]
  if (goal === 'fat_loss') return [-0.75, -0.35]
  return [-0.15, 0.15]
}

function rebalanceMacros(params: {
  baseTargets: MacroTargets
  deltaKcal: number
  refWeightKg: number
  minFloorKcal: number
}): MacroTargets {
  const { baseTargets, deltaKcal, refWeightKg, minFloorKcal } = params
  const nextCalories = roundTo(
    Math.max(minFloorKcal, safeNum(baseTargets.calories) + deltaKcal),
    10,
  )

  // Keep protein anchored sensibly (never slashed unnecessarily)
  const anchoredProtein = Math.round(
    Math.max(safeNum(baseTargets.protein_g), clamp(refWeightKg * 1.6, 55, 220)),
  )

  // Keep healthy fat floor (~0.7 g/kg, >= 20% kcal)
  const minFat = Math.max(refWeightKg * 0.7, (nextCalories * 0.2) / 9)
  const fat_g = Math.round(
    Math.max(minFat, safeNum(baseTargets.fat_g) || (nextCalories * 0.25) / 9),
  )

  // Route primary calorie adjustment through carbs
  const remainingKcal = Math.max(0, nextCalories - anchoredProtein * 4 - fat_g * 9)
  const carbs_g = Math.round(remainingKcal / 4)
  const fiber_g = Math.round(clamp((nextCalories / 1000) * 14, 22, 42))

  return {
    calories: nextCalories,
    protein_g: anchoredProtein,
    carbs_g,
    fat_g,
    fiber_g,
    water_ml: safeNum(baseTargets.water_ml) || 3000,
  }
}

/**
 * Generates an actionable, deadband-gated target adjustment suggestion when earned.
 * Returns null if baseline isn't ready, adjustment is < 75 kcal, snoozed, or dismissed.
 */
export function buildTargetSuggestion(params: {
  estimate: AdaptiveTdeeEstimate
  profile: DietProfile | null
  todayKey: string
}): TargetSuggestion | null {
  const { estimate, profile, todayKey } = params
  if (!profile || estimate.status !== 'ready') return null
  if (!profile.workout_targets || !profile.rest_targets) return null
  if (estimate.slopeKgPerWeek === null || estimate.latestTrendKg === null) return null

  const adaptiveMeta = profile.custom_measures?.adaptive
  if (adaptiveMeta?.snoozed_until && adaptiveMeta.snoozed_until > todayKey) {
    return null
  }

  const goal = normalizeGoal(profile.goal)
  const refWeight = estimate.latestTrendKg
  const isUnder18 = profile.age !== null && profile.age < 18

  const [minPct, maxPct] = getGoalPaceBandPctPerWeek(goal)
  const targetMidPct = (minPct + maxPct) / 2
  const desiredKcalDeltaFromTdee =
    ((targetMidPct / 100) * refWeight * KCAL_PER_KG_APPROX) / 7

  const currentWorkout = profile.workout_targets
  const currentRest = profile.rest_targets
  const currentAvgTarget =
    (safeNum(currentWorkout.calories) + safeNum(currentRest.calories)) / 2

  let idealDailyTarget = estimate.estimatedTdee + desiredKcalDeltaFromTdee
  if (isUnder18 && goal === 'fat_loss') {
    // Keep under-18 adjustments conservative and never push sharp deficits
    idealDailyTarget = Math.max(idealDailyTarget, estimate.estimatedTdee - 150)
  }

  const rawAdjustment = idealDailyTarget - currentAvgTarget

  // Anti-nagging deadband (< 75 kcal/day noise floor)
  if (Math.abs(rawAdjustment) < DEADBAND_KCAL) return null

  // Clamp single step to [±100, ±200] kcal rounded cleanly to 25 kcal increments
  const sign = rawAdjustment > 0 ? 1 : -1
  const clampedMag = clamp(Math.abs(rawAdjustment), 100, isUnder18 && sign < 0 ? 125 : 200)
  const deltaKcalPerDay = sign * roundTo(clampedMag, 25)

  // Slight tilt onto Workout Day carbs for training fuel
  const workoutDelta = sign * roundTo(Math.abs(deltaKcalPerDay) * 1.15, 10)
  const restDelta = sign * roundTo(Math.abs(deltaKcalPerDay) * 0.85, 10)

  const minFloor = isUnder18
    ? Math.max(1600, estimate.priorTdee - 250)
    : profile.sex === 'female'
      ? 1250
      : 1450

  const suggestedWorkout = rebalanceMacros({
    baseTargets: currentWorkout,
    deltaKcal: workoutDelta,
    refWeightKg: refWeight,
    minFloorKcal: minFloor,
  })
  const suggestedRest = rebalanceMacros({
    baseTargets: currentRest,
    deltaKcal: restDelta,
    refWeightKg: refWeight,
    minFloorKcal: minFloor,
  })

  const signature = `${goal}:${deltaKcalPerDay}:${Math.round(currentAvgTarget / 25) * 25}`
  if (adaptiveMeta?.dismissed_signature === signature) {
    return null
  }

  const slopeStr = `${estimate.slopeKgPerWeek > 0 ? '+' : ''}${estimate.slopeKgPerWeek.toFixed(2)} kg/wk`
  const avgStr = estimate.avgCompleteIntakeKcal?.toLocaleString('en-IN') ?? '—'
  const tdeeStr = estimate.estimatedTdee.toLocaleString('en-IN')
  const goalText =
    goal === 'lean_gain'
      ? 'lean gain'
      : goal === 'fat_loss'
        ? 'steady fat loss'
        : 'maintenance'
  const deltaStr = `${deltaKcalPerDay > 0 ? '+' : ''}${deltaKcalPerDay} kcal`

  const rationale = `Trend weight moved ${slopeStr} over ${estimate.spanDays} days at ~${avgStr} avg kcal — estimated maintenance is ~${tdeeStr} kcal. A ${deltaStr} nudge keeps you on pace for ${goalText}.`

  const targetPaceLabel =
    goal === 'lean_gain'
      ? `+${minPct}% to +${maxPct}% / wk`
      : goal === 'fat_loss'
        ? `${minPct}% to ${maxPct}% / wk`
        : `${minPct}% to +${maxPct}% / wk`

  return {
    signature,
    deltaKcalPerDay,
    currentWorkout,
    currentRest,
    suggestedWorkout,
    suggestedRest,
    rationale,
    targetPaceLabel,
    manualOverrideActive: Boolean(profile.manual_override),
    under18SafeMode: isUnder18,
  }
}
