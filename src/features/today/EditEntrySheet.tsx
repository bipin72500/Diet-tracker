import { Loader2, Minus, Plus, Trash2 } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { BottomSheet } from '../../components/BottomSheet'
import {
  computeFoodNutrients,
  DEFAULT_CUSTOM_MEASURES,
  resolveUnitGrams,
} from '../../lib/foodUnits'
import { MEAL_SLOTS, normalizeMealSlot } from '../../lib/meals'
import { normalizeNutrients, safeNum, scaleNutrients } from '../../lib/nutrition'
import {
  applyOilDelta,
  detectOilTier,
  estimateOilTsp,
  formatOilLabel,
} from '../../lib/oilEstimate'
import type {
  CustomMeasures,
  DietEntry,
  DietFood,
  DietRecipe,
  MealSlot,
  NutrientValues,
  OilStyle,
} from '../../types/database'

export interface EditEntryPatch {
  title: string
  meal_slot: MealSlot
  quantity: number
  unit: string
  grams_equiv: number | null
  is_outside: boolean
  auto_oil_tsp: number | null
  nutrients: NutrientValues
}

interface EditEntrySheetProps {
  entry: DietEntry | null
  foods: DietFood[]
  recipes: DietRecipe[]
  customMeasures?: CustomMeasures
  oilStyle?: OilStyle | string
  onClose: () => void
  onSave: (entryId: string, patch: EditEntryPatch) => Promise<void>
  onDelete: (entry: DietEntry) => void
}

export function EditEntrySheet({
  entry,
  foods,
  recipes,
  customMeasures = DEFAULT_CUSTOM_MEASURES,
  oilStyle = 'normal',
  onClose,
  onSave,
  onDelete,
}: EditEntrySheetProps) {
  return (
    <BottomSheet
      open={Boolean(entry)}
      onClose={onClose}
      title={entry ? entry.title : 'Edit item'}
      subtitle="Edits apply only to this day"
    >
      {entry && (
        <EditEntryForm
          key={entry.id}
          entry={entry}
          foods={foods}
          recipes={recipes}
          customMeasures={customMeasures}
          oilStyle={oilStyle}
          onClose={onClose}
          onSave={onSave}
          onDelete={onDelete}
        />
      )}
    </BottomSheet>
  )
}

const fmtInput = (val: number): string => {
  if (!Number.isFinite(val) || val === 0) return '0'
  return String(Math.round(val * 10) / 10)
}

function EditEntryForm({
  entry,
  foods,
  recipes,
  customMeasures,
  oilStyle,
  onClose,
  onSave,
  onDelete,
}: {
  entry: DietEntry
  foods: DietFood[]
  recipes: DietRecipe[]
  customMeasures: CustomMeasures
  oilStyle: OilStyle | string
  onClose: () => void
  onSave: EditEntrySheetProps['onSave']
  onDelete: EditEntrySheetProps['onDelete']
}) {
  const linkedFood = useMemo(
    () => (entry.food_id ? foods.find((f) => f.id === entry.food_id) ?? null : null),
    [entry.food_id, foods],
  )
  const linkedRecipe = useMemo(
    () =>
      entry.recipe_id ? recipes.find((r) => r.id === entry.recipe_id) ?? null : null,
    [entry.recipe_id, recipes],
  )

  const initialQty = entry.quantity > 0 ? entry.quantity : 1
  const baseNutrientsRef = useRef<NutrientValues>(normalizeNutrients(entry.nutrients))
  const baseQtyRef = useRef<number>(initialQty)

  const [title, setTitle] = useState(entry.title)
  const [mealSlot, setMealSlot] = useState<MealSlot>(() =>
    normalizeMealSlot(entry.meal_slot),
  )
  const [quantity, setQuantity] = useState<string>(String(initialQty))
  const [unit, setUnit] = useState(entry.unit || 'serving')
  const [isOutside, setIsOutside] = useState(Boolean(entry.is_outside))
  const [oilTsp, setOilTsp] = useState<number>(safeNum(entry.auto_oil_tsp))
  const [manualOverride, setManualOverride] = useState(false)
  const [nutrients, setNutrients] = useState<NutrientValues>(() =>
    normalizeNutrients(entry.nutrients),
  )
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const oilTier = linkedFood ? detectOilTier(linkedFood) : 'none'

  const recomputeFromLinked = (
    nextQty: number,
    nextUnitLabel: string,
    nextOutside: boolean,
    nextOilOverride: number | null,
  ) => {
    if (linkedFood) {
      const unitObj =
        linkedFood.units.find((u) => u.label === nextUnitLabel) ??
        linkedFood.units[0] ?? { label: nextUnitLabel, grams: 1 }
      const { grams_equiv, nutrients: raw } = computeFoodNutrients(
        linkedFood.per_100g,
        nextQty,
        unitObj,
        customMeasures,
      )
      const est = estimateOilTsp({
        tier: oilTier,
        oilStyle,
        isOutside: nextOutside,
        gramsEquiv: grams_equiv,
      })
      const activeOil = nextOilOverride !== null ? nextOilOverride : est
      setOilTsp(activeOil)
      setNutrients(applyOilDelta(raw, activeOil))
      return
    }
    if (linkedRecipe) {
      const baseServings = linkedRecipe.servings > 0 ? linkedRecipe.servings : 1
      setNutrients(
        scaleNutrients(linkedRecipe.computed_totals, baseServings, nextQty),
      )
      return
    }
    // Unlinked manual entry fallback: proportional scale from base snapshot
    const base = baseNutrientsRef.current
    const hasBaseMacros =
      base.calories > 0 ||
      base.protein_g > 0 ||
      base.carbs_g > 0 ||
      base.fat_g > 0 ||
      base.fiber_g > 0
    if (hasBaseMacros && baseQtyRef.current > 0) {
      setNutrients(scaleNutrients(base, baseQtyRef.current, nextQty))
    }
  }

  const stepQuantity = (delta: number) => {
    const isGramLike = unit === 'g' || unit === 'ml'
    const actualDelta = isGramLike ? (delta > 0 ? 25 : -25) : delta
    const current = safeNum(quantity) || 1
    const nextQty = Math.max(
      isGramLike ? 5 : 0.25,
      Math.round((current + actualDelta) * 100) / 100,
    )
    setQuantity(String(nextQty))
    if (!manualOverride) {
      recomputeFromLinked(nextQty, unit, isOutside, oilTier !== 'none' ? null : 0)
    } else {
      const base = baseNutrientsRef.current
      if (baseQtyRef.current > 0) {
        setNutrients(scaleNutrients(base, baseQtyRef.current, nextQty))
      }
    }
  }

  const handleUnitChange = (nextLabel: string) => {
    setUnit(nextLabel)
    setManualOverride(false)
    const isGramLike = nextLabel === 'g' || nextLabel === 'ml'
    const curQty = safeNum(quantity) || 1
    const nextQty =
      isGramLike && curQty <= 5 ? 100 : !isGramLike && curQty >= 50 ? 1 : curQty
    setQuantity(String(nextQty))
    recomputeFromLinked(nextQty, nextLabel, isOutside, oilTier !== 'none' ? null : 0)
  }

  const handleToggleOutside = () => {
    const next = !isOutside
    setIsOutside(next)
    if (!manualOverride && linkedFood && oilTier !== 'none') {
      recomputeFromLinked(safeNum(quantity) || 1, unit, next, null)
    }
  }

  const handleCycleOil = () => {
    if (!linkedFood || oilTier === 'none') return
    const unitObj =
      linkedFood.units.find((u) => u.label === unit) ??
      linkedFood.units[0] ?? { label: unit, grams: 1 }
    const { grams_equiv } = computeFoodNutrients(
      linkedFood.per_100g,
      safeNum(quantity) || 1,
      unitObj,
      customMeasures,
    )
    const autoTsp = estimateOilTsp({
      tier: oilTier,
      oilStyle,
      isOutside,
      gramsEquiv: grams_equiv,
    })
    const nextTsp = oilTsp === 0 ? autoTsp : oilTsp === autoTsp ? autoTsp + 0.5 : 0
    setManualOverride(false)
    recomputeFromLinked(safeNum(quantity) || 1, unit, isOutside, nextTsp)
  }

  const handleMacroInput = (key: keyof NutrientValues, raw: string) => {
    const nextVal = safeNum(raw)
    setManualOverride(true)
    setNutrients((prev) => {
      const updated = { ...prev, [key]: nextVal }
      baseNutrientsRef.current = updated
      baseQtyRef.current = safeNum(quantity) > 0 ? safeNum(quantity) : 1
      return updated
    })
  }

  const handleSave = async () => {
    if (saving) return
    const trimmed = title.trim()
    if (!trimmed) {
      setError('Item title cannot be empty.')
      return
    }
    const qty = safeNum(quantity) > 0 ? safeNum(quantity) : 1
    let gramsEquiv: number | null = entry.grams_equiv
    if (linkedFood) {
      const unitObj =
        linkedFood.units.find((u) => u.label === unit) ??
        linkedFood.units[0] ?? { label: unit, grams: 1 }
      gramsEquiv = Number(
        (qty * resolveUnitGrams(unitObj, customMeasures)).toFixed(1),
      )
    }

    setSaving(true)
    setError(null)
    try {
      await onSave(entry.id, {
        title: trimmed,
        meal_slot: mealSlot,
        quantity: qty,
        unit: unit.trim() || 'serving',
        grams_equiv: gramsEquiv,
        is_outside: isOutside,
        auto_oil_tsp: oilTsp > 0 ? oilTsp : null,
        nutrients: {
          calories: Number(nutrients.calories.toFixed(1)),
          protein_g: Number(nutrients.protein_g.toFixed(1)),
          carbs_g: Number(nutrients.carbs_g.toFixed(1)),
          fat_g: Number(nutrients.fat_g.toFixed(1)),
          fiber_g: Number(nutrients.fiber_g.toFixed(1)),
        },
      })
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save changes.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-4">
      <label className="block">
        <span className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
          Title
        </span>
        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
        />
      </label>

      {/* Quantity stepper + dynamic food units */}
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)] p-3.5">
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs font-medium text-[var(--text-secondary)]">
            Quantity
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => stepQuantity(-0.5)}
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
              onChange={(e) => {
                setQuantity(e.target.value)
                const parsed = safeNum(e.target.value)
                if (parsed > 0 && !manualOverride) {
                  recomputeFromLinked(parsed, unit, isOutside, oilTsp > 0 ? oilTsp : null)
                }
              }}
              className="tabular-nums w-16 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-center text-sm font-semibold text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
            />
            <button
              type="button"
              onClick={() => stepQuantity(0.5)}
              aria-label="Increase quantity"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text-primary)] active:scale-95"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Dynamic unit pills if linked to a DB food */}
        {linkedFood && linkedFood.units.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {linkedFood.units.map((u) => (
              <button
                key={u.label}
                type="button"
                onClick={() => handleUnitChange(u.label)}
                className={`tabular-nums rounded-full border px-2.5 py-1 text-[11px] font-medium ${
                  unit === u.label
                    ? 'border-[var(--accent)]/40 bg-[var(--accent-soft)] text-[var(--accent-text)]'
                    : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)]'
                }`}
              >
                {u.label}
              </button>
            ))}
          </div>
        )}

        <div className="mt-3 grid grid-cols-2 gap-2">
          <label className="block">
            <span className="mb-1 block text-[10px] text-[var(--text-muted)]">
              Unit
            </span>
            <input
              type="text"
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-[10px] text-[var(--text-muted)]">
              Move meal slot
            </span>
            <select
              value={mealSlot}
              onChange={(e) => setMealSlot(e.target.value as MealSlot)}
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
            >
              {MEAL_SLOTS.map((slot) => (
                <option key={slot.id} value={slot.id}>
                  {slot.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {/* Direct macro inputs */}
      <div className="grid grid-cols-5 gap-1.5">
        {(
          [
            ['calories', 'kcal'],
            ['protein_g', 'P (g)'],
            ['carbs_g', 'C (g)'],
            ['fat_g', 'F (g)'],
            ['fiber_g', 'Fib'],
          ] as const
        ).map(([key, label]) => (
          <label key={key} className="block">
            <span className="mb-1 block text-[10px] text-[var(--text-muted)]">
              {label}
            </span>
            <input
              type="number"
              inputMode="decimal"
              min={0}
              step="0.1"
              value={fmtInput(nutrients[key])}
              onChange={(e) => handleMacroInput(key, e.target.value)}
              className="tabular-nums w-full rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-2 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
            />
          </label>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={handleToggleOutside}
            className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
              isOutside
                ? 'border-[var(--warn)]/40 bg-[var(--warn-soft)] text-[var(--warn)]'
                : 'border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-secondary)]'
            }`}
          >
            {isOutside ? 'Bahar ka' : 'Ghar ka'}
          </button>

          {oilTier !== 'none' && (
            <button
              type="button"
              onClick={handleCycleOil}
              className="rounded-full border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-1.5 text-[11px] font-medium text-[var(--text-secondary)]"
            >
              {oilTsp > 0 ? `Auto-est: ${formatOilLabel(oilTsp)}` : 'Oil adj: Off (0)'}
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => {
            onDelete(entry)
            onClose()
          }}
          className="inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium text-[var(--warn)] hover:bg-[var(--warn-soft)] active:scale-95"
        >
          <Trash2 className="h-3.5 w-3.5" />
          Delete
        </button>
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
          void handleSave()
        }}
        disabled={saving}
        className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-3 text-sm font-semibold text-[#062118] transition-all hover:brightness-105 active:scale-[0.99] disabled:opacity-60"
      >
        {saving ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            Saving...
          </>
        ) : (
          'Save changes'
        )}
      </button>
    </div>
  )
}
