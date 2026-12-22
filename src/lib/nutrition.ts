import type { DietEntry, NutrientSnapshot, NutrientValues } from '../types/database'

export type { NutrientValues }

export const EMPTY_NUTRIENTS: NutrientValues = {
  calories: 0,
  protein_g: 0,
  carbs_g: 0,
  fat_g: 0,
  fiber_g: 0,
}

/** Converts any unknown/nullable numeric input into a finite non-negative number. */
export function safeNum(value: unknown): number {
  const parsed = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(parsed) || parsed < 0) return 0
  return parsed
}

/** Normalizes a partial/nullable nutrient snapshot to full canonical NutrientValues. */
export function normalizeNutrients(
  input: NutrientSnapshot | null | undefined,
): NutrientValues {
  if (!input || typeof input !== 'object') {
    return { ...EMPTY_NUTRIENTS }
  }
  return {
    calories: safeNum(input.calories),
    protein_g: safeNum(input.protein_g),
    carbs_g: safeNum(input.carbs_g),
    fat_g: safeNum(input.fat_g),
    fiber_g: safeNum(input.fiber_g),
  }
}

/** Adds two nutrient snapshots while preserving decimal precision. */
export function addNutrients(
  a: NutrientSnapshot | null | undefined,
  b: NutrientSnapshot | null | undefined,
): NutrientValues {
  const left = normalizeNutrients(a)
  const right = normalizeNutrients(b)
  return {
    calories: left.calories + right.calories,
    protein_g: left.protein_g + right.protein_g,
    carbs_g: left.carbs_g + right.carbs_g,
    fat_g: left.fat_g + right.fat_g,
    fiber_g: left.fiber_g + right.fiber_g,
  }
}

/** Sums nutrients strictly for entries marked `is_eaten = true`. */
export function sumEatenEntries(entries: readonly DietEntry[]): NutrientValues {
  return entries.reduce<NutrientValues>(
    (acc, entry) => (entry.is_eaten ? addNutrients(acc, entry.nutrients) : acc),
    { ...EMPTY_NUTRIENTS },
  )
}

/** Sums nutrients for a list of entries regardless of eaten state (e.g., slot planned preview). */
export function sumAllEntries(entries: readonly DietEntry[]): NutrientValues {
  return entries.reduce<NutrientValues>(
    (acc, entry) => addNutrients(acc, entry.nutrients),
    { ...EMPTY_NUTRIENTS },
  )
}

/**
 * Scales a base nutrient set proportionally from `baseQuantity` to `nextQuantity`.
 * Preserves full floating-point precision internally (rounding only at display).
 */
export function scaleNutrients(
  base: NutrientSnapshot | null | undefined,
  baseQuantity: number,
  nextQuantity: number,
): NutrientValues {
  const normalized = normalizeNutrients(base)
  const fromQty = safeNum(baseQuantity)
  const toQty = safeNum(nextQuantity)
  if (fromQty <= 0 || toQty <= 0) {
    return { ...EMPTY_NUTRIENTS }
  }
  const factor = toQty / fromQty
  return {
    calories: normalized.calories * factor,
    protein_g: normalized.protein_g * factor,
    carbs_g: normalized.carbs_g * factor,
    fat_g: normalized.fat_g * factor,
    fiber_g: normalized.fiber_g * factor,
  }
}

export interface TargetBalance {
  target: number
  consumed: number
  /** Positive when still remaining; 0 when at or over target. */
  remaining: number
  /** Positive when over target; 0 otherwise. */
  over: number
  /** Signed delta: target - consumed (negative means over target). */
  delta: number
  /** Unclamped ratio (consumed / target). */
  ratio: number
  isOver: boolean
}

/** Computes remaining balance and over-target delta safely for any metric. */
export function computeBalance(consumed: number, target: number): TargetBalance {
  const c = safeNum(consumed)
  const t = safeNum(target)
  const delta = t - c
  const isOver = t > 0 && c > t
  return {
    target: t,
    consumed: c,
    remaining: Math.max(0, delta),
    over: Math.max(0, c - t),
    delta,
    ratio: t > 0 ? c / t : 0,
    isOver,
  }
}

/** Rounds kcal to clean integer string (e.g. "1,840"). */
export function formatKcal(value: number | null | undefined): string {
  return Math.round(safeNum(value)).toLocaleString('en-IN')
}

/** Formats grams cleanly: whole integer if near integer, otherwise 1 decimal. */
export function formatGrams(value: number | null | undefined): string {
  const n = safeNum(value)
  const rounded = Math.round(n * 10) / 10
  return Number.isInteger(rounded) ? `${rounded}` : rounded.toFixed(1)
}

/** Formats quantity cleanly (up to 2 decimals, stripping trailing zeros). */
export function formatQuantity(value: number | null | undefined): string {
  const n = safeNum(value)
  if (n === 0) return '0'
  return Number(n.toFixed(2)).toString()
}

/** Builds a clean row subtitle like "2 roti • 12g P" or "1 katori • ~1 tsp oil". */
export function formatEntrySubtitle(entry: {
  quantity: number
  unit: string
  nutrients?: NutrientSnapshot | null
  is_outside?: boolean
  auto_oil_tsp?: number | null
}): string {
  const qty = formatQuantity(entry.quantity)
  const unit = entry.unit?.trim() || 'serving'
  const parts = [`${qty} ${unit}`]
  const protein = safeNum(entry.nutrients?.protein_g)
  if (protein > 0) {
    parts.push(`${formatGrams(protein)}g P`)
  }
  const oilTsp = safeNum(entry.auto_oil_tsp)
  if (oilTsp > 0) {
    const oilDisp = Number.isInteger(oilTsp) ? `${oilTsp}` : oilTsp.toFixed(1)
    parts.push(`~${oilDisp} tsp oil`)
  }
  if (entry.is_outside) {
    parts.push('Bahar')
  }
  return parts.join(' • ')
}
