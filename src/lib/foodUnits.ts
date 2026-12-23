import type {
  CalibrationKey,
  CustomMeasures,
  DietProfile,
  FoodUnit,
  NutrientSnapshot,
  NutrientValues,
} from '../types/database'
import { EMPTY_NUTRIENTS, normalizeNutrients, safeNum } from './nutrition'

export const DEFAULT_CUSTOM_MEASURES: CustomMeasures = {
  katori_g: 150,
  bowl_g: 200,
  plate_g: 300,
  glass_ml: 250,
  cup_ml: 200,
  roti_g: 35,
  scoop_g: 30,
  tbsp_ml: 15,
  tsp_ml: 5,
}

export const CALIBRATION_META: ReadonlyArray<{
  key: CalibrationKey
  label: string
  suffix: string
  min: number
  max: number
}> = [
  { key: 'katori_g', label: 'Katori', suffix: 'g', min: 50, max: 350 },
  { key: 'bowl_g', label: 'Bowl', suffix: 'g', min: 80, max: 500 },
  { key: 'plate_g', label: 'Plate', suffix: 'g', min: 120, max: 700 },
  { key: 'glass_ml', label: 'Glass', suffix: 'ml', min: 100, max: 500 },
  { key: 'cup_ml', label: 'Cup', suffix: 'ml', min: 80, max: 400 },
  { key: 'roti_g', label: 'Roti / Chapati', suffix: 'g', min: 15, max: 100 },
  { key: 'scoop_g', label: 'Protein scoop', suffix: 'g', min: 10, max: 80 },
  { key: 'tbsp_ml', label: 'Tablespoon (tbsp)', suffix: 'g/ml', min: 5, max: 30 },
  { key: 'tsp_ml', label: 'Teaspoon (tsp)', suffix: 'g/ml', min: 2, max: 15 },
]

const VALID_CALIBRATION_KEYS = new Set<string>(Object.keys(DEFAULT_CUSTOM_MEASURES))

export function isCalibrationKey(value: unknown): value is CalibrationKey {
  return typeof value === 'string' && VALID_CALIBRATION_KEYS.has(value)
}

/** Normalizes any partial measures object safely over Indian household defaults. */
export function normalizeCustomMeasures(
  input: Partial<CustomMeasures> | null | undefined,
): CustomMeasures {
  const result: CustomMeasures = { ...DEFAULT_CUSTOM_MEASURES }
  if (!input || typeof input !== 'object') return result
  for (const meta of CALIBRATION_META) {
    const val = safeNum(input[meta.key])
    if (val >= meta.min && val <= meta.max) {
      result[meta.key] = Math.round(val)
    }
  }
  return result
}

/** Extracts user-calibrated measures from profile without touching supplements. */
export function extractCustomMeasures(profile: DietProfile | null): CustomMeasures {
  return normalizeCustomMeasures(profile?.custom_measures?.measures)
}

/** Defensively converts JSON units (array or legacy label->grams object) to FoodUnit[]. */
export function normalizeFoodUnits(raw: unknown): FoodUnit[] {
  if (Array.isArray(raw)) {
    const normalized = raw
      .filter((u): u is Record<string, unknown> => Boolean(u && typeof u === 'object'))
      .map((u) => {
        const label = typeof u.label === 'string' ? u.label.trim() : ''
        const grams = safeNum(u.grams)
        if (!label || grams <= 0) return null
        const entry: FoodUnit = { label, grams }
        if (u.is_default === true) entry.is_default = true
        if (isCalibrationKey(u.calibration_key)) {
          entry.calibration_key = u.calibration_key
        }
        return entry
      })
      .filter((u): u is FoodUnit => u !== null)
    if (normalized.length > 0) return normalized
  } else if (raw && typeof raw === 'object') {
    const entries = Object.entries(raw as Record<string, unknown>)
      .map(([label, grams], idx): FoodUnit | null => {
        const g = safeNum(grams)
        if (!label.trim() || g <= 0) return null
        return { label: label.trim(), grams: g, is_default: idx === 0 }
      })
      .filter((u): u is FoodUnit => u !== null)
    if (entries.length > 0) return entries
  }

  return [
    { label: 'serving', grams: 100, is_default: true },
    { label: 'g', grams: 1 },
  ]
}

/** Picks the default unit for a food. */
export function getDefaultUnit(units: readonly FoodUnit[]): FoodUnit {
  if (units.length === 0) return { label: 'g', grams: 1, is_default: true }
  return units.find((u) => u.is_default) ?? units[0]
}

/** Resolves a unit's effective grams, honoring user's calibrated household measure when linked. */
export function resolveUnitGrams(
  unit: FoodUnit,
  customMeasures: CustomMeasures = DEFAULT_CUSTOM_MEASURES,
): number {
  if (unit.calibration_key) {
    const calibrated = safeNum(customMeasures[unit.calibration_key])
    if (calibrated > 0) return calibrated
  }
  const fallback = safeNum(unit.grams)
  return fallback > 0 ? fallback : 1
}

/** Computes exact decimal nutrients & grams equivalent for a food quantity + unit. */
export function computeFoodNutrients(
  per100g: NutrientSnapshot | null | undefined,
  quantity: number,
  unit: FoodUnit,
  customMeasures: CustomMeasures = DEFAULT_CUSTOM_MEASURES,
): { grams_equiv: number; nutrients: NutrientValues } {
  const qty = safeNum(quantity)
  if (qty <= 0) {
    return { grams_equiv: 0, nutrients: { ...EMPTY_NUTRIENTS } }
  }
  const gramsPerUnit = resolveUnitGrams(unit, customMeasures)
  const gramsEquiv = qty * gramsPerUnit
  const factor = gramsEquiv / 100
  const base = normalizeNutrients(per100g)

  return {
    grams_equiv: gramsEquiv,
    nutrients: {
      calories: base.calories * factor,
      protein_g: base.protein_g * factor,
      carbs_g: base.carbs_g * factor,
      fat_g: base.fat_g * factor,
      fiber_g: base.fiber_g * factor,
    },
  }
}

export const CUSTOM_UNIT_PRESETS: ReadonlyArray<{
  id: string
  label: string
  buildUnits: (servingGrams: number) => FoodUnit[]
}> = [
  {
    id: 'serving',
    label: 'Serving',
    buildUnits: (g) => [
      { label: 'serving', grams: g, is_default: true },
      { label: 'g', grams: 1 },
    ],
  },
  {
    id: 'piece',
    label: 'Piece',
    buildUnits: (g) => [
      { label: 'piece', grams: g, is_default: true },
      { label: 'g', grams: 1 },
    ],
  },
  {
    id: 'katori',
    label: 'Katori',
    buildUnits: (g) => [
      { label: 'katori', grams: g, is_default: true, calibration_key: 'katori_g' },
      { label: 'bowl', grams: Math.round(g * 1.33), calibration_key: 'bowl_g' },
      { label: 'g', grams: 1 },
    ],
  },
  {
    id: 'bowl',
    label: 'Bowl',
    buildUnits: (g) => [
      { label: 'bowl', grams: g, is_default: true, calibration_key: 'bowl_g' },
      { label: 'katori', grams: Math.round(g * 0.75), calibration_key: 'katori_g' },
      { label: 'g', grams: 1 },
    ],
  },
  {
    id: 'plate',
    label: 'Plate',
    buildUnits: (g) => [
      { label: 'plate', grams: g, is_default: true, calibration_key: 'plate_g' },
      { label: 'bowl', grams: Math.round(g * 0.67), calibration_key: 'bowl_g' },
      { label: 'g', grams: 1 },
    ],
  },
  {
    id: 'scoop',
    label: 'Scoop',
    buildUnits: (g) => [
      { label: 'scoop', grams: g, is_default: true, calibration_key: 'scoop_g' },
      { label: 'g', grams: 1 },
    ],
  },
  {
    id: 'liquid',
    label: 'Glass / ml',
    buildUnits: (g) => [
      { label: 'glass', grams: g, is_default: true, calibration_key: 'glass_ml' },
      { label: 'cup', grams: Math.round(g * 0.8), calibration_key: 'cup_ml' },
      { label: 'ml', grams: 1 },
    ],
  },
  {
    id: 'spoon',
    label: 'Tbsp / Tsp',
    buildUnits: (g) => [
      { label: 'tbsp', grams: g, is_default: true, calibration_key: 'tbsp_ml' },
      { label: 'tsp', grams: Math.max(1, Math.round(g / 3)), calibration_key: 'tsp_ml' },
      { label: 'g', grams: 1 },
    ],
  },
  {
    id: 'grams',
    label: 'Grams only',
    buildUnits: () => [{ label: 'g', grams: 1, is_default: true }],
  },
]

interface YieldRule {
  match: RegExp
  rawToCooked: number
  cookedLabel: string
}

const YIELD_RULES: readonly YieldRule[] = [
  { match: /\b(soya|soyabean|nutrela)\b/i, rawToCooked: 2.8, cookedLabel: 'boiled' },
  { match: /\b(white rice|brown rice|jeera rice|rice|chawal)\b/i, rawToCooked: 2.7, cookedLabel: 'cooked' },
  { match: /\b(oats|oatmeal)\b/i, rawToCooked: 3.0, cookedLabel: 'cooked' },
  { match: /\b(dal|daal|dhal|moong|toor|arhar|masoor|chana|urad|rajma|chole)\b/i, rawToCooked: 2.8, cookedLabel: 'cooked' },
  { match: /\b(chicken|murga)\b/i, rawToCooked: 0.75, cookedLabel: 'cooked' },
  { match: /\bpaneer\b/i, rawToCooked: 0.9, cookedLabel: 'cooked' },
]

export interface FoodYieldInfo {
  badge: 'Raw / Dry' | 'Cooked' | null
  hint: string | null
  factor: number | null
}

/**
 * Computes Raw/Dry vs Cooked badge and a live yield conversion hint
 * for core Indian staples (soya ~2.8x, rice ~2.7x, dals ~2.8x, oats ~3.0x, chicken ~0.75x, paneer ~0.9x).
 */
export function getFoodYieldInfo(
  name: string,
  defaultState: string | null | undefined,
  gramsEquiv: number | null,
): FoodYieldInfo {
  const lower = name.toLowerCase()
  const isRaw =
    defaultState === 'raw' || /\b(raw|dry|uncooked)\b/i.test(lower)
  const isCooked =
    defaultState === 'cooked' || /\b(cooked|boiled|steamed|porridge|curry|sabzi|bhurji|tadka|makhani)\b/i.test(lower)

  // Skip composite drinks/flours/chillas where plain yield factor would mislead
  const skipHint = /\b(drink|flour|atta|besan|chilla|paratha|biryani|pulao|khichdi|roasted|sprouts|milk|shake|powder)\b/i.test(lower)
  const rule = skipHint ? null : YIELD_RULES.find((r) => r.match.test(lower)) ?? null

  const badge: FoodYieldInfo['badge'] = isRaw
    ? 'Raw / Dry'
    : isCooked
      ? 'Cooked'
      : null

  if (!rule || !badge || !gramsEquiv || gramsEquiv <= 0) {
    return { badge, hint: null, factor: rule?.rawToCooked ?? null }
  }

  if (badge === 'Raw / Dry') {
    const cookedG = Math.round(gramsEquiv * rule.rawToCooked)
    return {
      badge,
      factor: rule.rawToCooked,
      hint: `${Math.round(gramsEquiv)}g raw ≈ ${cookedG}g ${rule.cookedLabel}`,
    }
  }

  const rawG = Math.round(gramsEquiv / rule.rawToCooked)
  return {
    badge,
    factor: rule.rawToCooked,
    hint: `${Math.round(gramsEquiv)}g ${rule.cookedLabel} ≈ ${rawG}g raw/dry`,
  }
}
