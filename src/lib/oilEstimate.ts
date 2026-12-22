import type { DietFood, NutrientValues, OilStyle } from '../types/database'
import { normalizeNutrients, safeNum } from './nutrition'
import { normalizeOilStyle } from './targets'

export type OilTier = 'none' | 'dry' | 'gravy' | 'rich'

/** Approximate internal baseline: 1 tsp (~5g) cooking oil/ghee. */
export const OIL_KCAL_PER_TSP = 45
export const OIL_FAT_G_PER_TSP = 5

const BASELINE_TSP_BY_TIER: Record<Exclude<OilTier, 'none'>, Record<OilStyle, number>> = {
  dry: { light: 0.5, normal: 1.0, rich: 1.5 },
  gravy: { light: 0.5, normal: 1.0, rich: 2.0 },
  rich: { light: 1.0, normal: 1.5, rich: 2.5 },
}

const OUTSIDE_MULTIPLIER: Record<Exclude<OilTier, 'none'>, number> = {
  dry: 1.5,
  gravy: 1.75,
  rich: 1.6,
}

const NONE_KEYWORDS = [
  'raw',
  'boiled',
  'steamed',
  'salad',
  'plain rice',
  'white rice',
  'brown rice',
  'roti',
  'chapati',
  'phulka',
  'bhakri',
  'idli',
  'whey',
  'isolate',
  'protein powder',
  'milk',
  'dahi',
  'curd',
  'yogurt',
  'chaas',
  'lassi',
  'ghee',
  'oil',
  'butter',
  'honey',
  'sugar',
  'jaggery',
  'chai',
  'coffee',
  'water',
  'biscuit',
  'chocolate',
  'protein bar',
  'bread',
  'oats',
  'cornflakes',
  'makhana',
  'murmura',
  'sattu',
  'egg white',
  'paneer (regular)',
  'paneer (low-fat)',
  'tofu',
]

const RICH_KEYWORDS = [
  'biryani',
  'makhani',
  'butter chicken',
  'kadai paneer',
  'shahi',
  'restaurant',
  'korma',
]

const GRAVY_KEYWORDS = [
  'dal',
  'daal',
  'tadka',
  'curry',
  'rajma',
  'chole',
  'chhole',
  'kadhi',
  'palak paneer',
  'matar paneer',
  'khichdi',
  'sambar',
  'gravy',
]

const DRY_KEYWORDS = [
  'sabzi',
  'bhurji',
  'poha',
  'upma',
  'pulao',
  'chilla',
  'cheela',
  'omelette',
  'omlette',
  'paratha',
  'dosa',
  'uttapam',
  'jeera rice',
  'bharta',
  'fry',
]

/**
 * Determines which oil tier applies to a food item.
 * Returns 'none' for raw, boiled, liquid, dairy, fruits, nuts, and pure fats (no double counting).
 */
export function detectOilTier(
  food: Pick<DietFood, 'name' | 'category' | 'default_state'> | {
    name: string
    category?: string | null
    default_state?: string | null
  },
): OilTier {
  const cat = (food.category ?? '').toLowerCase()
  const state = (food.default_state ?? '').toLowerCase()
  const name = food.name.toLowerCase()

  if (state === 'raw' || state === 'liquid' || state === 'ready') {
    // Ready dishes like Aloo Paratha/Samosa are already accounted for in their base values
    return 'none'
  }
  if (cat === 'fruits' || cat === 'nuts' || cat === 'fats' || cat === 'drinks' || cat === 'dairy' || cat === 'snacks') {
    return 'none'
  }

  if (RICH_KEYWORDS.some((kw) => name.includes(kw))) return 'rich'
  if (GRAVY_KEYWORDS.some((kw) => name.includes(kw))) return 'gravy'
  if (DRY_KEYWORDS.some((kw) => name.includes(kw))) return 'dry'

  if (NONE_KEYWORDS.some((kw) => name.includes(kw))) return 'none'
  if (cat === 'sabzi' || cat === 'dals') return 'gravy'
  return 'none'
}

/**
 * Silently estimates added cooking oil in teaspoons for a cooked Indian dish.
 * Scales gently relative to a ~180g serving, rounded to nearest 0.5 tsp.
 */
export function estimateOilTsp(params: {
  tier: OilTier
  oilStyle: OilStyle | string | null | undefined
  isOutside: boolean
  gramsEquiv: number
}): number {
  const { tier, isOutside } = params
  if (tier === 'none') return 0
  const grams = safeNum(params.gramsEquiv)
  if (grams <= 0) return 0

  const style = normalizeOilStyle(params.oilStyle)
  const baseTsp = BASELINE_TSP_BY_TIER[tier][style]
  const adjustedBase = isOutside ? baseTsp * OUTSIDE_MULTIPLIER[tier] : baseTsp

  // Gentle scaling relative to 180g bowl, clamped so huge/tiny entries stay sensible
  const portionFactor = Math.min(2.2, Math.max(0.4, grams / 180))
  const rawTsp = Math.min(4.0, Math.max(0.5, adjustedBase * portionFactor))
  return Math.round(rawTsp * 2) / 2
}

/** Adds approximate cooking oil kcal & fat delta to a base nutrient snapshot. */
export function applyOilDelta(
  base: NutrientValues,
  tsp: number,
): NutrientValues {
  const normalized = normalizeNutrients(base)
  const safeTsp = Math.max(0, safeNum(tsp))
  if (safeTsp === 0) return normalized
  return {
    ...normalized,
    calories: normalized.calories + safeTsp * OIL_KCAL_PER_TSP,
    fat_g: normalized.fat_g + safeTsp * OIL_FAT_G_PER_TSP,
  }
}

/** Quiet display label for optional auto-estimated oil pill. */
export function formatOilLabel(tsp: number | null | undefined): string | null {
  const n = safeNum(tsp)
  if (n <= 0) return null
  const display = Number.isInteger(n) ? `${n}` : n.toFixed(1)
  return `~${display} tsp oil`
}
