export type DayType = 'workout' | 'rest'

export type MealSlot = 'breakfast' | 'lunch' | 'snack' | 'dinner' | 'other'

export type Sex = 'male' | 'female' | 'other'

export type ActivityLevel =
  | 'sedentary'
  | 'light'
  | 'moderate'
  | 'active'
  | 'very_active'

export type Goal = 'lean_gain' | 'maintain' | 'fat_loss'

export type OilStyle = 'light' | 'normal' | 'rich'

export type FoodState = 'raw' | 'cooked' | 'ready' | 'liquid'

export type CalibrationKey =
  | 'katori_g'
  | 'bowl_g'
  | 'plate_g'
  | 'glass_ml'
  | 'cup_ml'
  | 'roti_g'
  | 'scoop_g'
  | 'tbsp_ml'
  | 'tsp_ml'

export type CustomMeasures = Record<CalibrationKey, number>

export interface FoodUnit {
  label: string
  grams: number
  is_default?: boolean
  calibration_key?: CalibrationKey
}

export interface NutrientValues {
  calories: number
  protein_g: number
  carbs_g: number
  fat_g: number
  fiber_g: number
}

export type NutrientSnapshot = Partial<NutrientValues>

export interface MacroTargets {
  calories: number
  protein_g: number
  carbs_g: number
  fat_g: number
  fiber_g: number
  water_ml: number
}

export interface SupplementConfig {
  id: string
  label: string
}

export interface AdaptiveMeta {
  snoozed_until?: string | null
  dismissed_signature?: string | null
  last_applied_at?: string | null
  last_applied_delta_kcal?: number | null
}

export interface ProfileCustomMeasures {
  supplements?: SupplementConfig[]
  measures?: Partial<CustomMeasures>
  adaptive?: AdaptiveMeta
  [key: string]: unknown
}

export interface DefaultPlanItem {
  id: string
  title: string
  quantity: number
  unit: string
  is_outside: boolean
  nutrients: NutrientValues
  food_id?: string | null
  recipe_id?: string | null
  grams_equiv?: number | null
  auto_oil_tsp?: number | null
  source_tag?: string
}

export interface RecipeIngredient {
  id: string
  food_id: string | null
  name: string
  quantity: number
  unit: string
  grams_equiv: number
  per_100g: NutrientValues
  units: FoodUnit[]
  nutrients: NutrientValues
}

export interface DietAllowedUser {
  email: string
  active: boolean
  role: string
  daily_scan_limit: number
  created_at: string
}

export interface DietProfile {
  user_id: string
  age: number | null
  height_cm: number | null
  weight_kg: number | null
  sex: Sex | string | null
  activity_level: ActivityLevel | string | null
  gym_days_per_week: number | null
  goal: Goal | string | null
  oil_style: OilStyle | string
  workout_targets: MacroTargets | null
  rest_targets: MacroTargets | null
  manual_override: boolean
  custom_measures: ProfileCustomMeasures
  updated_at: string
}

export interface DietFood {
  id: string
  user_id: string | null
  name: string
  hinglish_aliases: string[]
  category: string | null
  default_state: FoodState | string | null
  per_100g: NutrientSnapshot
  units: FoodUnit[]
  source: string | null
  created_at: string
}

export interface DietRecipe {
  id: string
  user_id: string
  title: string
  ingredients: RecipeIngredient[]
  servings: number
  unit_label: string
  computed_totals: NutrientSnapshot
  created_at: string
  updated_at: string
}

export interface DietDefaultPlan {
  id: string
  user_id: string
  plan_type: DayType | string
  meal_slot: MealSlot | string
  items: DefaultPlanItem[]
  updated_at: string
}

export interface DietDailyLog {
  id: string
  user_id: string
  log_date: string
  day_type: DayType | string
  water_ml: number
  bodyweight_kg: number | null
  supplements_done: Record<string, boolean>
  daily_note: string | null
  updated_at: string
}

export interface DietEntry {
  id: string
  user_id: string
  log_date: string
  meal_slot: MealSlot | string
  food_id: string | null
  recipe_id: string | null
  title: string
  quantity: number
  unit: string
  grams_equiv: number | null
  is_eaten: boolean
  is_outside: boolean
  auto_oil_tsp: number | null
  source_tag: string
  nutrients: NutrientSnapshot
  sort_order: number
  created_at: string
  updated_at: string
}

export interface DietScanUsage {
  id: string
  user_id: string
  scan_date: string
  count: number
  updated_at: string
}

export interface DietScanMemory {
  id: string
  user_id: string
  pattern_key: string
  correction: Record<string, unknown>
  updated_at: string
}
