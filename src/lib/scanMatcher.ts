import { normalizeQuery, rankLayer1Items } from './foodSearch'
import { computeFoodNutrients, getDefaultUnit, resolveUnitGrams } from './foodUnits'
import { generateId } from './meals'
import { normalizeNutrients, safeNum, scaleNutrients } from './nutrition'
import { applyOilDelta, detectOilTier, estimateOilTsp, type OilTier } from './oilEstimate'
import type {
  CustomMeasures,
  DietFood,
  DietRecipe,
  DietScanMemory,
  FoodUnit,
  MealSlot,
  NutrientValues,
  OilStyle,
} from '../types/database'
import type {
  ConfidenceLevel,
  DetectedNutritionLabel,
  DetectedPlateComponent,
  OilCue,
  ScanMemoryCorrection,
  ScanMode,
} from '../types/scan'

export interface ScanDraftItem {
  id: string
  patternKey: string
  included: boolean
  title: string
  rawName: string
  foodId: string | null
  recipeId: string | null
  quantity: number
  unit: string
  availableUnits: FoodUnit[]
  gramsEquiv: number | null
  per100g: NutrientValues
  recipeBaseServings: number | null
  recipeBaseTotals: NutrientValues | null
  mealSlot: MealSlot
  isOutside: boolean
  oilTier: OilTier
  autoOilTsp: number
  oilOverrideTsp: number | null // null = auto
  containsOilAlready: boolean
  isMixedDish: boolean
  suppressAutoOil: boolean
  sourceTag: 'indian_starter' | 'custom' | 'recipe' | 'weighed' | 'label' | 'ai_estimate' | 'memory' | 'open_food_facts' | 'usda'
  confidence: ConfidenceLevel
  pinX: number | null
  pinY: number | null
  nutrients: NutrientValues
  memoryApplied: boolean
}

export interface MatchContext {
  foods: readonly DietFood[]
  recipes: readonly DietRecipe[]
  memory: readonly DietScanMemory[]
  customMeasures: CustomMeasures
  oilStyle: OilStyle | string
  defaultMealSlot: MealSlot
  scanMode: ScanMode
  scaleGrams: number | null
}

const STANDALONE_FAT_WORDS = ['oil', 'ghee', 'butter', 'tel', 'makkhan', 'margarine']

export function normalizePatternKey(raw: string): string {
  return normalizeQuery(raw).slice(0, 64) || 'unknown'
}

export function isStandaloneFatName(name: string): boolean {
  const lower = normalizeQuery(name)
  return STANDALONE_FAT_WORDS.some((w) => lower === w || lower.startsWith(`${w} `) || lower.endsWith(` ${w}`))
}

function mapOilCueToStyle(oilCue: OilCue, homeOilStyle: OilStyle | string): OilStyle {
  if (oilCue === 'none' || oilCue === 'low') return 'light'
  if (oilCue === 'rich' || oilCue === 'glossy') return 'rich'
  if (oilCue === 'medium') return 'normal'
  if (homeOilStyle === 'light' || homeOilStyle === 'low') return 'light'
  if (homeOilStyle === 'rich') return 'rich'
  return 'normal'
}

/** Recomputes deterministic nutrients for a single draft item. */
export function recomputeDraftItem(
  item: ScanDraftItem,
  customMeasures: CustomMeasures,
  oilStyle: OilStyle | string,
): ScanDraftItem {
  const qty = Math.max(0.05, safeNum(item.quantity) || 1)

  if (item.recipeId && item.recipeBaseTotals) {
    const baseServ = item.recipeBaseServings && item.recipeBaseServings > 0 ? item.recipeBaseServings : 1
    return {
      ...item,
      quantity: qty,
      autoOilTsp: 0,
      nutrients: scaleNutrients(item.recipeBaseTotals, baseServ, qty),
    }
  }

  const unitObj =
    item.availableUnits.find((u) => u.label.toLowerCase() === item.unit.toLowerCase()) ??
    ({ label: item.unit, grams: item.gramsEquiv && qty > 0 ? item.gramsEquiv / qty : 100 } as FoodUnit)

  const { grams_equiv, nutrients: baseNutrients } = computeFoodNutrients(
    item.per100g,
    qty,
    unitObj,
    customMeasures,
  )

  const allowAutoOil =
    item.oilTier !== 'none' && !item.containsOilAlready && !item.suppressAutoOil

  let activeOilTsp = 0
  if (item.oilOverrideTsp !== null) {
    activeOilTsp = Math.max(0, safeNum(item.oilOverrideTsp))
  } else if (allowAutoOil) {
    activeOilTsp = estimateOilTsp({
      tier: item.oilTier,
      oilStyle,
      isOutside: item.isOutside,
      gramsEquiv: grams_equiv,
    })
  }

  return {
    ...item,
    quantity: qty,
    gramsEquiv: Number(grams_equiv.toFixed(1)),
    autoOilTsp: activeOilTsp,
    nutrients: applyOilDelta(baseNutrients, activeOilTsp),
  }
}

/**
 * Matches a single detected AI component using strict priority:
 * 1) diet_scan_memory learned correction
 * 2) User's recipes & personal diet_foods
 * 3) Global Indian starter diet_foods
 * 4) AI fallback_per_100g (source_tag = 'ai_estimate')
 */
export function matchDetectedComponent(
  comp: DetectedPlateComponent,
  ctx: MatchContext,
  options?: {
    hasStandaloneFatOnPlate?: boolean
    forcedSwapQuery?: string
    forcedOrigin?: 'home' | 'outside'
    forcedGrams?: number
  },
): ScanDraftItem {
  const queryBase = options?.forcedSwapQuery?.trim() || comp.raw_name
  const patternKey = normalizePatternKey(comp.raw_name)

  // Priority 1: self-learning memory override
  const memRow = !options?.forcedSwapQuery
    ? ctx.memory.find((m) => normalizePatternKey(m.pattern_key) === patternKey)
    : undefined
  const memCorr = (memRow?.correction ?? null) as ScanMemoryCorrection | null

  // Resolve food/recipe candidate
  let matchedFood: DietFood | null = null
  let matchedRecipe: DietRecipe | null = null
  let memoryApplied = false

  if (memCorr?.matched_recipe_id) {
    matchedRecipe = ctx.recipes.find((r) => r.id === memCorr.matched_recipe_id) ?? null
    if (matchedRecipe) memoryApplied = true
  }
  if (!matchedRecipe && memCorr?.matched_food_id) {
    matchedFood = ctx.foods.find((f) => f.id === memCorr.matched_food_id) ?? null
    if (matchedFood) memoryApplied = true
  }

  if (!matchedRecipe && !matchedFood) {
    const searchQuery =
      memCorr?.preferred_title ||
      (comp.hinglish_name && !options?.forcedSwapQuery
        ? `${queryBase} ${comp.hinglish_name}`
        : queryBase)

    const ranked = rankLayer1Items({
      foods: ctx.foods,
      recipes: ctx.recipes,
      query: searchQuery,
      mealSlot: ctx.defaultMealSlot,
      recentFreq: {},
      filter: 'all',
    })

    // Also try pure raw_name if compound query returned weak score
    let best = ranked[0]
    if ((!best || best.score < 55) && searchQuery !== queryBase) {
      const retry = rankLayer1Items({
        foods: ctx.foods,
        recipes: ctx.recipes,
        query: queryBase,
        mealSlot: ctx.defaultMealSlot,
        recentFreq: {},
        filter: 'all',
      })
      if (retry[0] && (!best || retry[0].score > best.score)) {
        best = retry[0]
      }
    }

    if (best && best.score >= 52) {
      if (best.kind === 'recipe') matchedRecipe = best.item
      else matchedFood = best.item
    }
  }

  const isWeighed = ctx.scanMode === 'kitchen_scale' && ctx.scaleGrams !== null && ctx.scaleGrams > 0
  const isOutside =
    options?.forcedOrigin === 'outside'
      ? true
      : options?.forcedOrigin === 'home'
        ? false
        : memCorr?.preferred_origin
          ? memCorr.preferred_origin === 'outside'
          : comp.origin_hint === 'outside'

  const effectiveOilStyle =
    !isOutside && comp.oil_cue && comp.oil_cue !== 'none'
      ? mapOilCueToStyle(comp.oil_cue, ctx.oilStyle)
      : ctx.oilStyle

  const suppressAutoOil = Boolean(options?.hasStandaloneFatOnPlate) && !isStandaloneFatName(comp.raw_name)

  // Case A: Matched recipe
  if (matchedRecipe) {
    const qty = Math.max(0.25, safeNum(comp.estimated_qty) || 1)
    const draft: ScanDraftItem = {
      id: comp.id || generateId(),
      patternKey,
      included: true,
      title: matchedRecipe.title,
      rawName: comp.raw_name,
      foodId: null,
      recipeId: matchedRecipe.id,
      quantity: qty,
      unit: matchedRecipe.unit_label || 'serving',
      availableUnits: [{ label: matchedRecipe.unit_label || 'serving', grams: 1, is_default: true }],
      gramsEquiv: null,
      per100g: { calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0, fiber_g: 0 },
      recipeBaseServings: matchedRecipe.servings > 0 ? matchedRecipe.servings : 1,
      recipeBaseTotals: normalizeNutrients(matchedRecipe.computed_totals),
      mealSlot: ctx.defaultMealSlot,
      isOutside,
      oilTier: 'none',
      autoOilTsp: 0,
      oilOverrideTsp: 0,
      containsOilAlready: true,
      isMixedDish: true,
      suppressAutoOil: true,
      sourceTag: memoryApplied ? 'memory' : 'recipe',
      confidence: comp.confidence ?? 'medium',
      pinX: Number.isFinite(comp.pin_x) ? comp.pin_x : null,
      pinY: Number.isFinite(comp.pin_y) ? comp.pin_y : null,
      nutrients: { calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0, fiber_g: 0 },
      memoryApplied,
    }
    return recomputeDraftItem(draft, ctx.customMeasures, effectiveOilStyle)
  }

  // Case B: Matched DB food or AI fallback
  const fallbackUnits: FoodUnit[] = [
    { label: comp.unit || 'serving', grams: Math.max(1, safeNum(comp.estimated_grams) || 100), is_default: true },
    { label: 'g', grams: 1 },
  ]
  const availableUnits = matchedFood ? matchedFood.units : fallbackUnits

  let chosenUnit: FoodUnit
  let chosenQty: number

  if (isWeighed && ctx.scaleGrams) {
    chosenUnit = availableUnits.find((u) => u.label === 'g') ?? { label: 'g', grams: 1 }
    chosenQty = Math.round(ctx.scaleGrams)
  } else if (options?.forcedGrams && options.forcedGrams > 0) {
    chosenUnit = availableUnits.find((u) => u.label === 'g') ?? { label: 'g', grams: 1 }
    chosenQty = Math.round(options.forcedGrams)
  } else if (memCorr?.preferred_grams && memCorr.preferred_grams > 0) {
    memoryApplied = true
    const prefUnit = memCorr.preferred_unit
      ? availableUnits.find((u) => u.label.toLowerCase() === memCorr.preferred_unit?.toLowerCase())
      : undefined
    if (prefUnit) {
      chosenUnit = prefUnit
      const uGrams = resolveUnitGrams(prefUnit, ctx.customMeasures)
      chosenQty = Math.max(0.25, Number((memCorr.preferred_grams / uGrams).toFixed(2)))
    } else {
      chosenUnit = availableUnits.find((u) => u.label === 'g') ?? { label: 'g', grams: 1 }
      chosenQty = Math.round(memCorr.preferred_grams)
    }
  } else {
    const matchedByLabel = availableUnits.find(
      (u) => u.label.toLowerCase() === (comp.unit || '').toLowerCase(),
    )
    chosenUnit = matchedByLabel ?? getDefaultUnit(availableUnits)
    chosenQty = Math.max(0.25, safeNum(comp.estimated_qty) || 1)
    if (!matchedByLabel && safeNum(comp.estimated_grams) > 0) {
      const unitGrams = resolveUnitGrams(chosenUnit, ctx.customMeasures)
      if (unitGrams > 0) {
        chosenQty = Math.max(0.25, Math.round((comp.estimated_grams / unitGrams) * 4) / 4)
      }
    }
  }

  const oilTier: OilTier = matchedFood
    ? detectOilTier(matchedFood)
    : detectOilTier({
        name: comp.raw_name,
        category: null,
        default_state:
          comp.visual_state === 'raw' ? 'raw' : comp.visual_state === 'dry' ? 'cooked' : comp.visual_state === 'gravy' ? 'cooked' : 'ready',
      })

  const containsOilAlready =
    Boolean(comp.contains_oil_already) || isStandaloneFatName(matchedFood?.name ?? comp.raw_name)

  const sourceTag: ScanDraftItem['sourceTag'] = isWeighed
    ? 'weighed'
    : memoryApplied
      ? 'memory'
      : matchedFood
        ? matchedFood.user_id
          ? (matchedFood.source === 'open_food_facts'
              ? 'open_food_facts'
              : matchedFood.source === 'usda'
                ? 'usda'
                : 'custom')
          : 'indian_starter'
        : 'ai_estimate'

  const draft: ScanDraftItem = {
    id: comp.id || generateId(),
    patternKey,
    included: true,
    title: matchedFood?.name ?? comp.raw_name,
    rawName: comp.raw_name,
    foodId: matchedFood?.id ?? null,
    recipeId: null,
    quantity: chosenQty,
    unit: chosenUnit.label,
    availableUnits,
    gramsEquiv: safeNum(comp.estimated_grams) || null,
    per100g: matchedFood
      ? normalizeNutrients(matchedFood.per_100g)
      : normalizeNutrients(comp.fallback_per_100g),
    recipeBaseServings: null,
    recipeBaseTotals: null,
    mealSlot: ctx.defaultMealSlot,
    isOutside,
    oilTier: isStandaloneFatName(matchedFood?.name ?? comp.raw_name) ? 'none' : oilTier,
    autoOilTsp: 0,
    oilOverrideTsp:
      memCorr?.oil_override_tsp !== undefined ? memCorr.oil_override_tsp : null,
    containsOilAlready,
    isMixedDish: Boolean(comp.is_mixed_dish),
    suppressAutoOil,
    sourceTag,
    confidence: comp.confidence ?? 'medium',
    pinX: Number.isFinite(comp.pin_x) ? comp.pin_x : null,
    pinY: Number.isFinite(comp.pin_y) ? comp.pin_y : null,
    nutrients: { calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0, fiber_g: 0 },
    memoryApplied,
  }

  return recomputeDraftItem(draft, ctx.customMeasures, effectiveOilStyle)
}

/** Matches an entire list of detected components with double-oil-count plate guard. */
export function matchAllPlateComponents(
  components: readonly DetectedPlateComponent[],
  ctx: MatchContext,
): ScanDraftItem[] {
  const hasStandaloneFatOnPlate = components.some((c) => isStandaloneFatName(c.raw_name))
  return components.map((comp) =>
    matchDetectedComponent(comp, ctx, { hasStandaloneFatOnPlate }),
  )
}

/** Scales Nutrition Label OCR values between `per_serving` and `per_100g`. */
export function scaleNutritionLabel(
  label: DetectedNutritionLabel,
  targetBasis: 'per_serving' | 'per_100g',
): NutrientValues {
  const base: NutrientValues = {
    calories: safeNum(label.calories),
    protein_g: safeNum(label.protein_g),
    carbs_g: safeNum(label.carbs_g),
    fat_g: safeNum(label.fat_g),
    fiber_g: safeNum(label.fiber_g),
  }

  const sourceBasis = label.basis === 'per_100ml' ? 'per_100g' : label.basis
  const servingG = safeNum(label.serving_size_g)

  if (sourceBasis === 'unclear' || servingG <= 0 || sourceBasis === targetBasis) {
    return base
  }

  const factor = sourceBasis === 'per_serving' && targetBasis === 'per_100g'
    ? 100 / servingG
    : servingG / 100

  return {
    calories: Number((base.calories * factor).toFixed(1)),
    protein_g: Number((base.protein_g * factor).toFixed(1)),
    carbs_g: Number((base.carbs_g * factor).toFixed(1)),
    fat_g: Number((base.fat_g * factor).toFixed(1)),
    fiber_g: Number((base.fiber_g * factor).toFixed(1)),
  }
}
