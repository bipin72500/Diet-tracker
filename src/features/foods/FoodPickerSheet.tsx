import {
  BookmarkPlus,
  Camera,
  ChevronLeft,
  ChefHat,
  Globe,
  Loader2,
  Minus,
  Plus,
  Search,
  Sparkles,
  Utensils,
  X,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { BottomSheet } from '../../components/BottomSheet'
import { upsertRecipe, upsertUserFood } from '../../lib/data'
import {
  searchExternalFoods,
  type ExternalFoodCandidate,
} from '../../lib/externalFoods'
import { rankLayer1Items } from '../../lib/foodSearch'
import {
  computeFoodNutrients,
  getDefaultUnit,
  getFoodYieldInfo,
  resolveUnitGrams,
} from '../../lib/foodUnits'
import { generateId, gentleHaptic, MEAL_SLOTS } from '../../lib/meals'
import {
  formatGrams,
  formatKcal,
  safeNum,
  scaleNutrients,
} from '../../lib/nutrition'
import {
  applyOilDelta,
  detectOilTier,
  estimateOilTsp,
  formatOilLabel,
} from '../../lib/oilEstimate'
import type {
  CustomMeasures,
  DietFood,
  DietRecipe,
  FoodUnit,
  MealSlot,
  NutrientValues,
  OilStyle,
} from '../../types/database'

const LAST_USED_KEY = 'platelog_last_used_food_v1'
interface LastUsedEntry {
  qty: string
  unit: string
  oilPreset: number | null
}
function readLastUsedMap(): Record<string, LastUsedEntry> {
  if (typeof window === 'undefined') return {}
  try {
    const raw = window.localStorage.getItem(LAST_USED_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as unknown
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, LastUsedEntry>)
      : {}
  } catch {
    return {}
  }
}
function saveLastUsedEntry(foodId: string, entry: LastUsedEntry): void {
  if (!foodId || typeof window === 'undefined') return
  try {
    const map = readLastUsedMap()
    map[foodId] = entry
    window.localStorage.setItem(LAST_USED_KEY, JSON.stringify(map))
  } catch {
    // Non-fatal
  }
}

export interface FoodPickResult {
  mealSlot: MealSlot
  foodId: string | null
  recipeId: string | null
  title: string
  quantity: number
  unit: string
  gramsEquiv: number | null
  isOutside: boolean
  isEaten: boolean
  autoOilTsp: number | null
  sourceTag: string
  nutrients: NutrientValues
}

interface FoodPickerSheetProps {
  open: boolean
  mode: 'entry' | 'plan'
  userId: string
  initialSlot: MealSlot
  subtitle?: string
  foods: DietFood[]
  recipes: DietRecipe[]
  recentFreq: Record<string, number>
  customMeasures: CustomMeasures
  oilStyle: OilStyle | string
  onClose: () => void
  onPick: (result: FoodPickResult) => Promise<void>
  onFoodCached: (food: DietFood) => void
  onOpenCustomFood: (initialName: string) => void
  onOpenRecipeBuilder: () => void
  onOpenScan?: () => void
  onRecipeSaved?: (recipe: DietRecipe) => void
}

type SelectedTarget =
  | { kind: 'food'; food: DietFood }
  | { kind: 'recipe'; recipe: DietRecipe }
  | { kind: 'manual' }

export function FoodPickerSheet({
  open,
  mode,
  userId,
  initialSlot,
  subtitle,
  foods,
  recipes,
  recentFreq,
  customMeasures,
  oilStyle,
  onClose,
  onPick,
  onFoodCached,
  onOpenCustomFood,
  onOpenRecipeBuilder,
  onOpenScan,
  onRecipeSaved,
}: FoodPickerSheetProps) {
  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={mode === 'plan' ? 'Add to default plan' : 'Add food'}
      subtitle={subtitle ?? 'Search Indian starter DB, recipes & online'}
    >
      {open && (
        <FoodPickerBody
          key={`${mode}-${initialSlot}`}
          mode={mode}
          userId={userId}
          initialSlot={initialSlot}
          foods={foods}
          recipes={recipes}
          recentFreq={recentFreq}
          customMeasures={customMeasures}
          oilStyle={oilStyle}
          onClose={onClose}
          onPick={onPick}
          onFoodCached={onFoodCached}
          onOpenCustomFood={onOpenCustomFood}
          onOpenRecipeBuilder={onOpenRecipeBuilder}
          onOpenScan={onOpenScan}
          onRecipeSaved={onRecipeSaved}
        />
      )}
    </BottomSheet>
  )
}

function FoodPickerBody({
  mode,
  userId,
  initialSlot,
  foods,
  recipes,
  recentFreq,
  customMeasures,
  oilStyle,
  onClose,
  onPick,
  onFoodCached,
  onOpenCustomFood,
  onOpenRecipeBuilder,
  onOpenScan,
  onRecipeSaved,
}: Omit<FoodPickerSheetProps, 'open' | 'subtitle'>) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<'all' | 'recipes' | 'custom'>('all')
  const [selected, setSelected] = useState<SelectedTarget | null>(null)
  const [mealSlot, setMealSlot] = useState<MealSlot>(initialSlot)

  // External Layer 2 search state
  const [externalResults, setExternalResults] = useState<ExternalFoodCandidate[]>([])
  const [externalLoading, setExternalLoading] = useState(false)
  const [externalSearchedQuery, setExternalSearchedQuery] = useState<string>('')
  const [cachingExtId, setCachingExtId] = useState<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const [manualOnlineTrigger, setManualOnlineTrigger] = useState(0)

  // Selection configurator state
  const [quantity, setQuantity] = useState('1')
  const [unit, setUnit] = useState<FoodUnit>({ label: 'serving', grams: 100 })
  const [isOutside, setIsOutside] = useState(false)
  const [isEaten, setIsEaten] = useState(mode === 'entry')
  const [oilOverride, setOilOverride] = useState<number | null>(null) // null = auto
  const [manualTitle, setManualTitle] = useState('')
  const [manualUnit, setManualUnit] = useState('serving')
  const [manualMacros, setManualMacros] = useState<NutrientValues>({
    calories: 0,
    protein_g: 0,
    carbs_g: 0,
    fat_g: 0,
    fiber_g: 0,
  })
  const [submitting, setSubmitting] = useState(false)
  const [savingCombo, setSavingCombo] = useState(false)
  const [comboSavedMsg, setComboSavedMsg] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const layer1 = useMemo(
    () =>
      rankLayer1Items({
        foods,
        recipes,
        query,
        mealSlot,
        recentFreq,
        filter,
      }),
    [filter, foods, mealSlot, query, recentFreq, recipes],
  )

  const frequentChips = useMemo(() => {
    const entries = Object.entries(recentFreq)
      .filter(([, count]) => count > 0)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
    const chips: Array<
      | { kind: 'food'; food: DietFood; key: string; label: string; sub: string }
      | { kind: 'recipe'; recipe: DietRecipe; key: string; label: string; sub: string }
    > = []
    for (const [normTitle] of entries) {
      if (chips.length >= 8) break
      const recipe = recipes.find((r) => r.title.toLowerCase().trim() === normTitle)
      if (recipe) {
        chips.push({
          kind: 'recipe',
          recipe,
          key: `r-${recipe.id}`,
          label: recipe.title,
          sub: `1 ${recipe.unit_label || 'serving'}`,
        })
        continue
      }
      const food = foods.find((f) => f.name.toLowerCase().trim() === normTitle)
      if (food) {
        const defUnit = getDefaultUnit(food.units)
        chips.push({
          kind: 'food',
          food,
          key: `f-${food.id}`,
          label: food.name,
          sub: `1 ${defUnit.label}`,
        })
      }
    }
    return chips
  }, [foods, recentFreq, recipes])

  const trimmedQuery = query.trim()

  // Layer 2 auto-trigger (debounced 400ms) when >= 3 chars and sparse Layer 1 results
  useEffect(() => {
    abortRef.current?.abort()
    if (trimmedQuery.length < 3 || filter !== 'all') {
      return
    }
    const shouldAutoSearch = layer1.length <= 3 || manualOnlineTrigger > 0
    if (!shouldAutoSearch) return
    if (externalSearchedQuery === trimmedQuery && manualOnlineTrigger === 0) return

    const controller = new AbortController()
    abortRef.current = controller
    const timer = window.setTimeout(() => {
      setExternalLoading(true)
      searchExternalFoods(trimmedQuery, controller.signal)
        .then((res) => {
          if (controller.signal.aborted) return
          setExternalResults(res)
          setExternalSearchedQuery(trimmedQuery)
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            setExternalResults([])
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) {
            setExternalLoading(false)
          }
        })
    }, 400)

    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [externalSearchedQuery, filter, layer1.length, manualOnlineTrigger, trimmedQuery])

  const openFoodConfig = (food: DietFood) => {
    setSelected({ kind: 'food', food })
    const saved = food.id ? readLastUsedMap()[food.id] : undefined
    const matchedUnit = saved
      ? food.units.find((u) => u.label.toLowerCase() === saved.unit.toLowerCase())
      : undefined
    setUnit(matchedUnit ?? getDefaultUnit(food.units))
    setQuantity(saved && safeNum(saved.qty) > 0 ? saved.qty : '1')
    setIsOutside(false)
    setOilOverride(
      saved && typeof saved.oilPreset === 'number' ? saved.oilPreset : null,
    )
    setComboSavedMsg(null)
    setIsEaten(mode === 'entry')
    setError(null)
  }

  const openRecipeConfig = (recipe: DietRecipe) => {
    setSelected({ kind: 'recipe', recipe })
    setUnit({ label: recipe.unit_label || 'serving', grams: 1 })
    setQuantity('1')
    setIsOutside(false)
    setOilOverride(null)
    setIsEaten(mode === 'entry')
    setError(null)
  }

  const openManualConfig = () => {
    setSelected({ kind: 'manual' })
    setManualTitle(trimmedQuery)
    setQuantity('1')
    setManualUnit('serving')
    setManualMacros({
      calories: 0,
      protein_g: 0,
      carbs_g: 0,
      fat_g: 0,
      fiber_g: 0,
    })
    setIsOutside(false)
    setIsEaten(mode === 'entry')
    setError(null)
  }

  const handlePickExternal = async (candidate: ExternalFoodCandidate) => {
    if (cachingExtId) return
    // Deduplicate against already cached personal foods by name
    const existing = foods.find(
      (f) => f.user_id && f.name.toLowerCase() === candidate.name.toLowerCase(),
    )
    if (existing) {
      openFoodConfig(existing)
      return
    }

    setCachingExtId(candidate.externalId)
    setError(null)
    try {
      const saved = await upsertUserFood({
        userId,
        name: candidate.name,
        hinglishAliases: candidate.brand ? [candidate.brand.toLowerCase()] : [],
        category: candidate.category,
        defaultState: 'ready',
        per100g: candidate.per_100g,
        units: candidate.units,
        source: candidate.source,
      })
      onFoodCached(saved)
      openFoodConfig(saved)
    } catch {
      // Fallback: open transient object if caching failed
      openFoodConfig({
        id: '',
        user_id: userId,
        name: candidate.name,
        hinglish_aliases: [],
        category: candidate.category,
        default_state: 'ready',
        per_100g: candidate.per_100g,
        units: candidate.units,
        source: candidate.source,
        created_at: '',
      })
    } finally {
      setCachingExtId(null)
    }
  }

  // Live preview calculation for selected food/recipe
  const preview = useMemo(() => {
    const qty = Math.max(0, safeNum(quantity))
    if (!selected || selected.kind === 'manual') {
      return {
        gramsEquiv: null,
        oilTier: 'none' as const,
        autoOilTsp: 0,
        yieldInfo: { badge: null, hint: null, factor: null },
        finalNutrients: manualMacros,
      }
    }

    if (selected.kind === 'recipe') {
      const baseServings = selected.recipe.servings > 0 ? selected.recipe.servings : 1
      const finalNutrients = scaleNutrients(
        selected.recipe.computed_totals,
        baseServings,
        qty,
      )
      return {
        gramsEquiv: null,
        oilTier: 'none' as const,
        autoOilTsp: 0,
        yieldInfo: { badge: null, hint: null, factor: null },
        finalNutrients,
      }
    }

    const { grams_equiv, nutrients } = computeFoodNutrients(
      selected.food.per_100g,
      qty,
      unit,
      customMeasures,
    )
    const oilTier = detectOilTier(selected.food)
    const estimatedTsp = estimateOilTsp({
      tier: oilTier,
      oilStyle,
      isOutside,
      gramsEquiv: grams_equiv,
    })
    const activeOilTsp = oilOverride !== null ? oilOverride : estimatedTsp
    const finalNutrients = applyOilDelta(nutrients, activeOilTsp)
    const yieldInfo = getFoodYieldInfo(
      selected.food.name,
      selected.food.default_state,
      grams_equiv,
    )

    return {
      gramsEquiv: grams_equiv,
      oilTier,
      autoOilTsp: activeOilTsp,
      yieldInfo,
      finalNutrients,
    }
  }, [customMeasures, isOutside, manualMacros, oilOverride, oilStyle, quantity, selected, unit])

  const handleQuickChipAdd = async (
    chip:
      | { kind: 'food'; food: DietFood }
      | { kind: 'recipe'; recipe: DietRecipe },
  ) => {
    if (submitting) return
    setSubmitting(true)
    setError(null)
    try {
      if (chip.kind === 'recipe') {
        const baseServ = chip.recipe.servings > 0 ? chip.recipe.servings : 1
        const nutrients = scaleNutrients(chip.recipe.computed_totals, baseServ, 1)
        await onPick({
          mealSlot,
          foodId: null,
          recipeId: chip.recipe.id,
          title: chip.recipe.title,
          quantity: 1,
          unit: chip.recipe.unit_label || 'serving',
          gramsEquiv: null,
          isOutside: false,
          isEaten: mode === 'entry',
          autoOilTsp: null,
          sourceTag: 'recipe',
          nutrients,
        })
      } else {
        const defUnit = getDefaultUnit(chip.food.units)
        const { grams_equiv, nutrients } = computeFoodNutrients(
          chip.food.per_100g,
          1,
          defUnit,
          customMeasures,
        )
        const tier = detectOilTier(chip.food)
        const tsp = estimateOilTsp({
          tier,
          oilStyle,
          isOutside: false,
          gramsEquiv: grams_equiv,
        })
        const finalN = applyOilDelta(nutrients, tsp)
        await onPick({
          mealSlot,
          foodId: chip.food.id || null,
          recipeId: null,
          title: chip.food.name,
          quantity: 1,
          unit: defUnit.label,
          gramsEquiv: Number(grams_equiv.toFixed(1)),
          isOutside: false,
          isEaten: mode === 'entry',
          autoOilTsp: tsp > 0 ? tsp : null,
          sourceTag: chip.food.source || 'manual',
          nutrients: {
            calories: Number(finalN.calories.toFixed(1)),
            protein_g: Number(finalN.protein_g.toFixed(1)),
            carbs_g: Number(finalN.carbs_g.toFixed(1)),
            fat_g: Number(finalN.fat_g.toFixed(1)),
            fiber_g: Number(finalN.fiber_g.toFixed(1)),
          },
        })
      }
      gentleHaptic(10)
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add item.')
    } finally {
      setSubmitting(false)
    }
  }

  const handleSaveAsCombo = async () => {
    if (!selected || selected.kind !== 'food' || savingCombo) return
    const qty = safeNum(quantity)
    if (qty <= 0) return
    setSavingCombo(true)
    setComboSavedMsg(null)
    setError(null)
    try {
      const oilTag =
        preview.autoOilTsp > 0 ? ` + ${formatOilLabel(preview.autoOilTsp)} oil` : ''
      const comboTitle = `${selected.food.name} (${qty} ${unit.label}${oilTag})`
      const saved = await upsertRecipe({
        userId,
        title: comboTitle.slice(0, 80),
        ingredients: [
          {
            id: generateId(),
            food_id: selected.food.id || null,
            name: selected.food.name,
            quantity: qty,
            unit: unit.label,
            grams_equiv: preview.gramsEquiv ?? qty,
            per_100g: {
              calories: Number((selected.food.per_100g.calories ?? 0).toFixed(1)),
              protein_g: Number((selected.food.per_100g.protein_g ?? 0).toFixed(1)),
              carbs_g: Number((selected.food.per_100g.carbs_g ?? 0).toFixed(1)),
              fat_g: Number((selected.food.per_100g.fat_g ?? 0).toFixed(1)),
              fiber_g: Number((selected.food.per_100g.fiber_g ?? 0).toFixed(1)),
            },
            units: selected.food.units,
            nutrients: {
              calories: Number(preview.finalNutrients.calories.toFixed(1)),
              protein_g: Number(preview.finalNutrients.protein_g.toFixed(1)),
              carbs_g: Number(preview.finalNutrients.carbs_g.toFixed(1)),
              fat_g: Number(preview.finalNutrients.fat_g.toFixed(1)),
              fiber_g: Number(preview.finalNutrients.fiber_g.toFixed(1)),
            },
          },
        ],
        servings: 1,
        unitLabel: 'combo',
        computedTotals: {
          calories: Number(preview.finalNutrients.calories.toFixed(1)),
          protein_g: Number(preview.finalNutrients.protein_g.toFixed(1)),
          carbs_g: Number(preview.finalNutrients.carbs_g.toFixed(1)),
          fat_g: Number(preview.finalNutrients.fat_g.toFixed(1)),
          fiber_g: Number(preview.finalNutrients.fiber_g.toFixed(1)),
        },
      })
      onRecipeSaved?.(saved)
      setComboSavedMsg('Saved to Recipes for 1-tap reuse')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save combo.')
    } finally {
      setSavingCombo(false)
    }
  }

  const handleConfirm = async () => {
    if (!selected || submitting) return
    const qty = safeNum(quantity)
    if (qty <= 0) {
      setError('Enter a quantity greater than 0.')
      return
    }

    setSubmitting(true)
    setError(null)
    try {
      if (selected.kind === 'manual') {
        const title = manualTitle.trim()
        if (!title) {
          setError('Enter an item name.')
          setSubmitting(false)
          return
        }
        await onPick({
          mealSlot,
          foodId: null,
          recipeId: null,
          title,
          quantity: qty,
          unit: manualUnit.trim() || 'serving',
          gramsEquiv: null,
          isOutside,
          isEaten,
          autoOilTsp: null,
          sourceTag: 'manual',
          nutrients: manualMacros,
        })
      } else if (selected.kind === 'recipe') {
        await onPick({
          mealSlot,
          foodId: null,
          recipeId: selected.recipe.id,
          title: selected.recipe.title,
          quantity: qty,
          unit: selected.recipe.unit_label || 'serving',
          gramsEquiv: null,
          isOutside: false,
          isEaten,
          autoOilTsp: null,
          sourceTag: 'recipe',
          nutrients: preview.finalNutrients,
        })
      } else {
        await onPick({
          mealSlot,
          foodId: selected.food.id || null,
          recipeId: null,
          title: selected.food.name,
          quantity: qty,
          unit: unit.label,
          gramsEquiv: preview.gramsEquiv
            ? Number(preview.gramsEquiv.toFixed(1))
            : null,
          isOutside,
          isEaten,
          autoOilTsp: preview.autoOilTsp > 0 ? preview.autoOilTsp : null,
          sourceTag: selected.food.source || 'manual',
          nutrients: {
            calories: Number(preview.finalNutrients.calories.toFixed(1)),
            protein_g: Number(preview.finalNutrients.protein_g.toFixed(1)),
            carbs_g: Number(preview.finalNutrients.carbs_g.toFixed(1)),
            fat_g: Number(preview.finalNutrients.fat_g.toFixed(1)),
            fiber_g: Number(preview.finalNutrients.fiber_g.toFixed(1)),
          },
        })
        if (selected.food.id) {
          saveLastUsedEntry(selected.food.id, {
            qty: String(qty),
            unit: unit.label,
            oilPreset: oilOverride,
          })
        }
      }
      gentleHaptic(10)
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add item.')
    } finally {
      setSubmitting(false)
    }
  }

  // Detail / configurator step
  if (selected) {
    const titleLabel =
      selected.kind === 'food'
        ? selected.food.name
        : selected.kind === 'recipe'
          ? selected.recipe.title
          : 'Quick manual note'

    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={() => setSelected(null)}
          className="inline-flex items-center gap-1 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
          Back to search
        </button>

        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold tracking-tight text-[var(--text-primary)]">
              {titleLabel}
            </h3>
            {selected.kind === 'food' && preview.yieldInfo.badge && (
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                  preview.yieldInfo.badge === 'Raw / Dry'
                    ? 'bg-[var(--warn-soft)] text-[var(--warn)]'
                    : 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                }`}
              >
                {preview.yieldInfo.badge}
              </span>
            )}
          </div>
          {selected.kind === 'food' && preview.gramsEquiv !== null && (
            <p className="tabular-nums mt-0.5 text-xs text-[var(--text-muted)]">
              ≈ {Math.round(preview.gramsEquiv)} g total
              {preview.yieldInfo.hint ? ` · ${preview.yieldInfo.hint}` : selected.food.default_state ? ` · ${selected.food.default_state}` : ''}
            </p>
          )}
        </div>

        {selected.kind === 'manual' && (
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
              Item title
            </span>
            <input
              type="text"
              autoFocus
              value={manualTitle}
              onChange={(e) => setManualTitle(e.target.value)}
              placeholder="e.g. Homemade chutney, office snack"
              className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
            />
          </label>
        )}

        {/* Quantity stepper */}
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)] p-3.5">
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs font-medium text-[var(--text-secondary)]">
              Quantity
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const step = unit.label === 'g' || unit.label === 'ml' ? 25 : 0.5
                  const next = Math.max(
                    unit.label === 'g' || unit.label === 'ml' ? 5 : 0.25,
                    (safeNum(quantity) || 1) - step,
                  )
                  setQuantity(String(Number(next.toFixed(2))))
                }}
                aria-label="Decrease quantity"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text-primary)] active:scale-95"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
              <input
                type="number"
                inputMode="decimal"
                step="0.25"
                min="0.1"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                className="tabular-nums w-16 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-center text-sm font-semibold text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  const step = unit.label === 'g' || unit.label === 'ml' ? 25 : 0.5
                  const next = (safeNum(quantity) || 0) + step
                  setQuantity(String(Number(next.toFixed(2))))
                }}
                aria-label="Increase quantity"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text-primary)] active:scale-95"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Food-specific unit pills */}
          {selected.kind === 'food' && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {selected.food.units.map((u) => {
                const active = u.label === unit.label
                const g = resolveUnitGrams(u, customMeasures)
                return (
                  <button
                    key={u.label}
                    type="button"
                    onClick={() => {
                      setUnit(u)
                      // Default nicely to 100 when switching to raw g/ml
                      if ((u.label === 'g' || u.label === 'ml') && safeNum(quantity) <= 5) {
                        setQuantity('100')
                      } else if (u.label !== 'g' && u.label !== 'ml' && safeNum(quantity) >= 50) {
                        setQuantity('1')
                      }
                    }}
                    className={`tabular-nums rounded-full border px-3 py-1.5 text-[11px] font-medium transition-colors ${
                      active
                        ? 'border-[var(--accent)]/40 bg-[var(--accent-soft)] text-[var(--accent-text)]'
                        : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {u.label}
                    {u.label !== 'g' && u.label !== 'ml' ? ` (${Math.round(g)}g)` : ''}
                  </button>
                )
              })}
            </div>
          )}

          {selected.kind === 'manual' && (
            <div className="mt-3 space-y-2">
              <input
                type="text"
                placeholder="Unit (serving, bowl, piece)"
                value={manualUnit}
                onChange={(e) => setManualUnit(e.target.value)}
                className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
              />
              <div className="grid grid-cols-5 gap-1.5">
                {(
                  [
                    ['calories', 'kcal'],
                    ['protein_g', 'P'],
                    ['carbs_g', 'C'],
                    ['fat_g', 'F'],
                    ['fiber_g', 'Fib'],
                  ] as const
                ).map(([k, lbl]) => (
                  <label key={k} className="block">
                    <span className="mb-0.5 block text-[10px] text-[var(--text-muted)]">
                      {lbl}
                    </span>
                    <input
                      type="number"
                      inputMode="decimal"
                      min={0}
                      value={manualMacros[k] || ''}
                      onChange={(e) =>
                        setManualMacros((prev) => ({
                          ...prev,
                          [k]: safeNum(e.target.value),
                        }))
                      }
                      className="tabular-nums w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-xs text-[var(--text-primary)]"
                    />
                  </label>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* 1-tap cooking oil modifier + Ghar/Bahar toggle */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-[var(--text-secondary)]">
              Cooking oil (optional)
            </span>
            {(selected.kind === 'manual' || preview.oilTier !== 'none') && (
              <button
                type="button"
                onClick={() => {
                  setIsOutside((prev) => !prev)
                  setOilOverride(null)
                }}
                className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  isOutside
                    ? 'border-[var(--warn)]/40 bg-[var(--warn-soft)] text-[var(--warn)]'
                    : 'border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-secondary)]'
                }`}
              >
                {isOutside ? 'Bahar ka' : 'Ghar ka'}
              </button>
            )}
          </div>
          {selected.kind === 'food' && (
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  { tsp: 0, label: 'Plain / Boiled', meta: '+0g fat · +0 kcal' },
                  { tsp: 1, label: 'Light ~1 tsp', meta: '+5g fat · +45 kcal' },
                  { tsp: 2, label: 'Moderate ~2 tsp', meta: '+10g fat · +90 kcal' },
                  { tsp: 3, label: 'Fried ~1 tbsp', meta: '+15g fat · +135 kcal' },
                ] as const
              ).map((opt) => {
                const active =
                  oilOverride === opt.tsp ||
                  (oilOverride === null && Math.round(preview.autoOilTsp) === opt.tsp)
                return (
                  <button
                    key={opt.tsp}
                    type="button"
                    onClick={() =>
                      setOilOverride((prev) => (prev === opt.tsp ? null : opt.tsp))
                    }
                    className={`rounded-xl border px-2.5 py-2 text-left transition-colors ${
                      active
                        ? 'border-[var(--accent)]/40 bg-[var(--accent-soft)] text-[var(--accent-text)]'
                        : 'border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-secondary)]'
                    }`}
                  >
                    <span className="block text-[11px] font-medium leading-tight">
                      {opt.label}
                    </span>
                    <span className="tabular-nums mt-0.5 block text-[10px] opacity-80">
                      {opt.meta}
                    </span>
                  </button>
                )
              })}
            </div>
          )}
          {selected.kind === 'food' && preview.autoOilTsp > 0 && oilOverride === null && (
            <p className="text-[10px] text-[var(--text-muted)]">
              Auto-est: {formatOilLabel(preview.autoOilTsp)} · tap any pill to override
            </p>
          )}
        </div>

        {/* Meal slot & Eaten toggle (entry mode only) */}
        {mode === 'entry' && (
          <div className="flex items-center gap-2">
            <select
              value={mealSlot}
              onChange={(e) => setMealSlot(e.target.value as MealSlot)}
              className="min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
            >
              {MEAL_SLOTS.map((slot) => (
                <option key={slot.id} value={slot.id}>
                  {slot.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setIsEaten((prev) => !prev)}
              className={`shrink-0 rounded-xl border px-3 py-2 text-xs font-medium ${
                isEaten
                  ? 'border-[var(--accent)]/40 bg-[var(--accent-soft)] text-[var(--accent-text)]'
                  : 'border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-secondary)]'
              }`}
            >
              {isEaten ? 'Eaten' : 'Planned'}
            </button>
          </div>
        )}

        {/* Live nutrition summary */}
        <div className="tabular-nums rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)] px-4 py-3 text-center">
          <p className="text-lg font-semibold text-[var(--text-primary)]">
            {formatKcal(preview.finalNutrients.calories)}{' '}
            <span className="text-xs font-normal text-[var(--text-muted)]">kcal</span>
          </p>
          <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
            P {formatGrams(preview.finalNutrients.protein_g)}g • C{' '}
            {formatGrams(preview.finalNutrients.carbs_g)}g • F{' '}
            {formatGrams(preview.finalNutrients.fat_g)}g • Fib{' '}
            {formatGrams(preview.finalNutrients.fiber_g)}g
          </p>
        </div>

        {error && (
          <p
            role="alert"
            className="rounded-xl border border-[var(--warn)]/30 bg-[var(--warn-soft)] px-3 py-2 text-xs text-[var(--warn)]"
          >
            {error}
          </p>
        )}

        <button
          type="button"
          onClick={() => {
            void handleConfirm()
          }}
          disabled={submitting}
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-3 text-sm font-semibold text-[#062118] transition-all hover:brightness-105 active:scale-[0.99] disabled:opacity-60"
        >
          {submitting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Adding...
            </>
          ) : mode === 'plan' ? (
            'Add to Default Plan'
          ) : (
            `Add to ${MEAL_SLOTS.find((s) => s.id === mealSlot)?.shortLabel ?? 'Meal'}`
          )}
        </button>

        {selected.kind === 'food' && onRecipeSaved && (
          <button
            type="button"
            disabled={savingCombo}
            onClick={() => {
              void handleSaveAsCombo()
            }}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-4 py-2.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-60"
          >
            <BookmarkPlus className="h-3.5 w-3.5 text-[var(--accent-text)]" />
            {savingCombo
              ? 'Saving combo...'
              : comboSavedMsg ?? 'Save item + oil as reusable combo'}
          </button>
        )}
      </div>
    )
  }

  // Search view (Layers 1, 2, and 3)
  return (
    <div className="space-y-3.5">
      {/* Search bar */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setManualOnlineTrigger(0)
            }}
            placeholder="Search roti, anda, paneer, whey..."
            className="w-full rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)] py-2.5 pl-10 pr-9 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
          />
          {query && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => {
                setQuery('')
                setManualOnlineTrigger(0)
              }}
              className="absolute right-2 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        {onOpenScan && mode === 'entry' && (
          <button
            type="button"
            aria-label="Scan photo instead"
            title="Scan photo"
            onClick={() => {
              onClose()
              onOpenScan()
            }}
            className="theme-transition flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--accent-text)] hover:border-[var(--accent)]/40 hover:bg-[var(--accent-soft)] active:scale-95"
          >
            <Camera className="h-4.5 w-4.5" />
          </button>
        )}
      </div>

      {/* 3 subtle pills */}
      <div className="flex items-center gap-1.5">
        {(
          [
            ['all', 'All'],
            ['recipes', 'Recipes'],
            ['custom', 'Custom'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setFilter(id)}
            className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
              filter === id
                ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                : 'border border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-secondary)]'
            }`}
          >
            {label}
          </button>
        ))}

        <button
          type="button"
          onClick={openManualConfig}
          className="ml-auto text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
        >
          Quick manual note
        </button>
      </div>

      {/* 1-tap Recent / Frequent quick-add chips */}
      {!trimmedQuery && filter === 'all' && frequentChips.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
            1-tap repeat
          </p>
          <div className="flex gap-1.5 overflow-x-auto pb-1">
            {frequentChips.map((chip) => (
              <button
                key={chip.key}
                type="button"
                disabled={submitting}
                onClick={() => {
                  void handleQuickChipAdd(chip)
                }}
                className="shrink-0 rounded-full border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-1.5 text-left transition-colors hover:border-[var(--accent)]/40 hover:bg-[var(--accent-soft)] disabled:opacity-50"
              >
                <span className="block max-w-[140px] truncate text-[11px] font-medium text-[var(--text-primary)]">
                  + {chip.label}
                </span>
                <span className="block text-[9px] text-[var(--text-muted)]">
                  {chip.sub}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Layer 1 instant results */}
      <div className="space-y-1.5">
        {!trimmedQuery && (
          <p className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
            {filter === 'recipes'
              ? 'Your recipes'
              : filter === 'custom'
                ? 'Your custom foods'
                : 'Quick picks'}
          </p>
        )}

        {layer1.length > 0 ? (
          <ul className="divide-y divide-[var(--border)] rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)] px-2">
            {layer1.map((cand) => {
              if (cand.kind === 'recipe') {
                const perKcal =
                  (cand.item.computed_totals.calories ?? 0) /
                  (cand.item.servings || 1)
                const perP =
                  (cand.item.computed_totals.protein_g ?? 0) /
                  (cand.item.servings || 1)
                return (
                  <li key={`r-${cand.id}`}>
                    <button
                      type="button"
                      onClick={() => openRecipeConfig(cand.item)}
                      className="flex w-full items-center justify-between gap-3 px-2 py-2.5 text-left hover:opacity-85"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <ChefHat className="h-4 w-4 shrink-0 text-[var(--accent-text)]" />
                        <div className="min-w-0">
                          <p className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                            {cand.item.title}
                          </p>
                          <p className="tabular-nums truncate text-[11px] text-[var(--text-muted)]">
                            Recipe · 1 {cand.item.unit_label} · {formatGrams(perP)}g P
                          </p>
                        </div>
                      </div>
                      <span className="tabular-nums shrink-0 text-xs font-semibold text-[var(--text-secondary)]">
                        {formatKcal(perKcal)}
                      </span>
                    </button>
                  </li>
                )
              }

              const defUnit = getDefaultUnit(cand.item.units)
              const sample = computeFoodNutrients(
                cand.item.per_100g,
                1,
                defUnit,
                customMeasures,
              )
              const rowYield = getFoodYieldInfo(
                cand.item.name,
                cand.item.default_state,
                sample.grams_equiv,
              )
              return (
                <li key={`f-${cand.id}`}>
                  <button
                    type="button"
                    onClick={() => openFoodConfig(cand.item)}
                    className="flex w-full items-center justify-between gap-3 px-2 py-2.5 text-left hover:opacity-85"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <Utensils className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <p className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                            {cand.item.name}
                          </p>
                          {rowYield.badge && (
                            <span
                              className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-medium ${
                                rowYield.badge === 'Raw / Dry'
                                  ? 'bg-[var(--warn-soft)] text-[var(--warn)]'
                                  : 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                              }`}
                            >
                              {rowYield.badge === 'Raw / Dry' ? 'Raw' : 'Cooked'}
                            </span>
                          )}
                        </div>
                        <p className="tabular-nums truncate text-[11px] text-[var(--text-muted)]">
                          1 {defUnit.label} · {formatGrams(sample.nutrients.protein_g)}g P
                          {cand.item.user_id ? ' · Personal' : ''}
                        </p>
                      </div>
                    </div>
                    <span className="tabular-nums shrink-0 text-xs font-semibold text-[var(--text-secondary)]">
                      {formatKcal(sample.nutrients.calories)}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        ) : (
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)] p-4 text-center">
            <p className="text-xs text-[var(--text-secondary)]">
              {trimmedQuery
                ? `No local match for "${trimmedQuery}".`
                : filter === 'recipes'
                  ? 'No recipes saved yet.'
                  : filter === 'custom'
                    ? 'No custom foods added yet.'
                    : 'Start typing to search Indian foods & recipes.'}
            </p>
          </div>
        )}
      </div>

      {/* Layer 2: Online free databases (Open Food Facts + optional USDA) */}
      {filter === 'all' && trimmedQuery.length >= 3 && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
              <Globe className="h-3 w-3" />
              Online databases
            </span>
            {!externalLoading && externalSearchedQuery !== trimmedQuery && (
              <button
                type="button"
                onClick={() => setManualOnlineTrigger((n) => n + 1)}
                className="text-[11px] font-medium text-[var(--accent-text)]"
              >
                Search online databases
              </button>
            )}
          </div>

          {externalLoading && (
            <div className="flex items-center gap-2 rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3.5 py-3 text-xs text-[var(--text-muted)]">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent)]" />
              Checking Open Food Facts &amp; USDA...
            </div>
          )}

          {!externalLoading && externalResults.length > 0 && (
            <ul className="divide-y divide-[var(--border)] rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)] px-2">
              {externalResults.map((item) => (
                <li key={item.externalId}>
                  <button
                    type="button"
                    disabled={cachingExtId === item.externalId}
                    onClick={() => {
                      void handlePickExternal(item)
                    }}
                    className="flex w-full items-center justify-between gap-3 px-2 py-2.5 text-left hover:opacity-85 disabled:opacity-50"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                        {item.name}
                      </p>
                      <p className="tabular-nums truncate text-[11px] text-[var(--text-muted)]">
                        {item.source === 'open_food_facts' ? 'Open Food Facts' : 'USDA'} ·
                        per 100g · {formatGrams(item.per_100g.protein_g)}g P
                      </p>
                    </div>
                    <span className="tabular-nums shrink-0 text-xs font-semibold text-[var(--text-secondary)]">
                      {cachingExtId === item.externalId ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        formatKcal(item.per_100g.calories)
                      )}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          {!externalLoading &&
            externalSearchedQuery === trimmedQuery &&
            externalResults.length === 0 && (
              <p className="text-[11px] text-[var(--text-muted)]">
                No extra online matches found.
              </p>
            )}
        </div>
      )}

      {/* Layer 3: Zero Dead End actions */}
      <div className="grid grid-cols-2 gap-2 pt-1">
        <button
          type="button"
          onClick={() => onOpenCustomFood(trimmedQuery)}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2.5 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] active:scale-[0.99]"
        >
          <Plus className="h-3.5 w-3.5 text-[var(--accent-text)]" />
          Quick custom food
        </button>
        <button
          type="button"
          onClick={onOpenRecipeBuilder}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2.5 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] active:scale-[0.99]"
        >
          <Sparkles className="h-3.5 w-3.5 text-[var(--accent-text)]" />
          Build recipe
        </button>
      </div>
    </div>
  )
}
