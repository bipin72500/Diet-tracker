import type {
  ActivityLevel,
  Goal,
  MacroTargets,
  OilStyle,
  Sex,
} from '../types/database'

export interface TargetCalcInput {
  age: number
  height_cm: number
  weight_kg: number
  sex: Sex
  activity_level: ActivityLevel
  gym_days_per_week: number
  goal: Goal
  oil_style: OilStyle
}

export interface CalculatedTargets {
  bmr: number
  tdee: number
  workout: MacroTargets
  rest: MacroTargets
  isUnder18: boolean
  notice: string | null
}

const ACTIVITY_MULTIPLIERS: Record<ActivityLevel, number> = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  active: 1.725,
  very_active: 1.9,
}

const OIL_STYLE_FAT_RATIO: Record<OilStyle, number> = {
  light: 0.23,
  normal: 0.27,
  rich: 0.31,
}

export const ACTIVITY_OPTIONS: Array<{
  value: ActivityLevel
  label: string
  hint: string
}> = [
  { value: 'sedentary', label: 'Sedentary', hint: 'Desk job, minimal walking' },
  { value: 'light', label: 'Lightly active', hint: '1–3 easy days or ~6k steps' },
  { value: 'moderate', label: 'Moderate', hint: '3–5 active days / regular walks' },
  { value: 'active', label: 'Active', hint: 'Hard training 5–6 days / week' },
  { value: 'very_active', label: 'Very active', hint: 'Physical job + daily training' },
]

export const GOAL_OPTIONS: Array<{
  value: Goal
  label: string
  hint: string
}> = [
  { value: 'fat_loss', label: 'Fat loss', hint: 'Steady, sustainable deficit' },
  { value: 'maintain', label: 'Maintain', hint: 'Hold weight, fuel training' },
  { value: 'lean_gain', label: 'Lean gain', hint: 'Controlled surplus for muscle' },
]

export const OIL_STYLE_OPTIONS: Array<{
  value: OilStyle
  label: string
  hint: string
}> = [
  { value: 'light', label: 'Kam tel', hint: 'Light tadka / air-fried' },
  { value: 'normal', label: 'Normal', hint: 'Everyday home cooking' },
  { value: 'rich', label: 'Rich', hint: 'Ghee / buttery / restaurant style' },
]

export function normalizeOilStyle(value: string | null | undefined): OilStyle {
  if (value === 'light' || value === 'low') return 'light'
  if (value === 'rich') return 'rich'
  return 'normal'
}

export function normalizeSex(value: string | null | undefined): Sex {
  if (value === 'female') return 'female'
  if (value === 'other') return 'other'
  return 'male'
}

export function normalizeActivityLevel(
  value: string | null | undefined,
): ActivityLevel {
  if (
    value === 'sedentary' ||
    value === 'light' ||
    value === 'moderate' ||
    value === 'active' ||
    value === 'very_active'
  ) {
    return value
  }
  return 'moderate'
}

export function normalizeGoal(value: string | null | undefined): Goal {
  if (value === 'fat_loss' || value === 'lean_gain') return value
  return 'maintain'
}

const clamp = (val: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, val))

const roundTo = (val: number, step: number): number =>
  Math.round(val / step) * step

function buildMacros(
  calories: number,
  proteinGrams: number,
  fatRatio: number,
  weightKg: number,
  isWorkoutDay: boolean,
): MacroTargets {
  const safeCalories = Math.max(1200, Math.round(calories))
  const protein_g = Math.round(clamp(proteinGrams, 45, 240))
  const proteinKcal = protein_g * 4

  // Keep fats healthy (at least 0.65 g/kg, capped so carbs stay reasonable)
  const rawFatG = (safeCalories * fatRatio) / 9
  const minFatG = weightKg * 0.65
  const maxFatG = Math.max(minFatG, (safeCalories - proteinKcal - 240) / 9)
  const fat_g = Math.round(clamp(rawFatG, minFatG, Math.min(maxFatG, 130)))

  const remainingKcal = Math.max(0, safeCalories - proteinKcal - fat_g * 9)
  const carbs_g = Math.round(remainingKcal / 4)

  // Fiber ~14 g per 1000 kcal, clamped to practical range
  const fiber_g = Math.round(clamp((safeCalories / 1000) * 14, 22, 42))

  // Water ~35 ml/kg + small bump on workout days, rounded to 250 ml
  const baseWater = weightKg * 35 + (isWorkoutDay ? 500 : 0)
  const water_ml = Math.round(clamp(roundTo(baseWater, 250), 2000, 4500))

  return {
    calories: roundTo(safeCalories, 10),
    protein_g,
    carbs_g,
    fat_g,
    fiber_g,
    water_ml,
  }
}

/**
 * Pure Mifflin-St Jeor target calculator.
 * Returns estimated starting points with separate Workout and Rest day targets.
 */
export function calculateTargets(input: TargetCalcInput): CalculatedTargets {
  const age = clamp(Math.round(input.age || 25), 13, 95)
  const heightCm = clamp(input.height_cm || 170, 120, 230)
  const weightKg = clamp(input.weight_kg || 70, 35, 220)
  const gymDays = clamp(Math.round(input.gym_days_per_week ?? 3), 0, 7)
  const isUnder18 = age < 18

  // Mifflin-St Jeor BMR
  const sexOffset =
    input.sex === 'male' ? 5 : input.sex === 'female' ? -161 : -78
  const bmr = 10 * weightKg + 6.25 * heightCm - 5 * age + sexOffset

  // Base activity multiplier + gentle nudge if gym frequency is high
  const baseMult = ACTIVITY_MULTIPLIERS[input.activity_level] ?? 1.55
  const gymAdjustment = gymDays >= 5 ? 0.04 : gymDays >= 3 ? 0 : -0.04
  const tdee = bmr * clamp(baseMult + gymAdjustment, 1.2, 1.95)

  // Conservative daily goal delta (gentle for <18 users)
  let delta = 0
  let notice: string | null = null
  if (input.goal === 'fat_loss') {
    delta = isUnder18 ? -150 : -Math.min(400, Math.max(250, tdee * 0.15))
    if (isUnder18) {
      notice =
        'Under 18 detected: deficit is kept gentle to support healthy growth. These are estimated starting points.'
    }
  } else if (input.goal === 'lean_gain') {
    delta = isUnder18 ? 200 : 250
  }

  // Protein ~1.6–2.0 g/kg for active/gym users, scaled gently by goal
  let proteinPerKg = gymDays >= 3 ? 1.8 : 1.6
  if (input.goal === 'fat_loss' && gymDays >= 2) proteinPerKg = 2.0
  if (input.goal === 'lean_gain' && gymDays >= 3) proteinPerKg = 1.8
  if (isUnder18) proteinPerKg = Math.min(proteinPerKg, 1.7)
  const proteinGrams = weightKg * proteinPerKg

  // Keep workout day slightly higher energy (carbs) and rest day slightly lower
  const avgCalories = tdee + delta
  const workoutShift = gymDays > 0 ? 120 : 0
  const restShift = gymDays > 0 ? -120 : 0

  // Floor prevents harsh deficits relative to BMR
  const minSafeFloor = isUnder18
    ? Math.max(1600, bmr * 1.1)
    : Math.max(input.sex === 'female' ? 1250 : 1450, bmr * 0.95)

  const fatRatio = OIL_STYLE_FAT_RATIO[input.oil_style] ?? 0.27

  const workout = buildMacros(
    Math.max(minSafeFloor, avgCalories + workoutShift),
    proteinGrams,
    Math.max(0.2, fatRatio - 0.02),
    weightKg,
    true,
  )
  const rest = buildMacros(
    Math.max(minSafeFloor, avgCalories + restShift),
    proteinGrams,
    fatRatio,
    weightKg,
    false,
  )

  return {
    bmr: Math.round(bmr),
    tdee: Math.round(tdee),
    workout,
    rest,
    isUnder18,
    notice:
      notice ??
      'Estimated starting points based on Mifflin-St Jeor — adjust anytime as your weight trend settles.',
  }
}
