import { Loader2, Plus, Search, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { BottomSheet } from '../../components/BottomSheet'
import { deleteRecipe, upsertRecipe } from '../../lib/data'
import { rankLayer1Items } from '../../lib/foodSearch'
import {
  computeFoodNutrients,
  getDefaultUnit,
} from '../../lib/foodUnits'
import { generateId } from '../../lib/meals'
import {
  addNutrients,
  EMPTY_NUTRIENTS,
  formatGrams,
  formatKcal,
  normalizeNutrients,
  safeNum,
  scaleNutrients,
} from '../../lib/nutrition'
import type {
  CustomMeasures,
  DietFood,
  DietRecipe,
  RecipeIngredient,
} from '../../types/database'

interface RecipeBuilderSheetProps {
  open: boolean
  userId: string
  foods: DietFood[]
  customMeasures: CustomMeasures
  editingRecipe?: DietRecipe | null
  onClose: () => void
  onSaved: (recipe: DietRecipe) => void
  onDeleted?: (recipeId: string) => void
}

const UNIT_LABELS = ['serving', 'glass', 'bowl', 'katori', 'plate', 'piece']

export function RecipeBuilderSheet({
  open,
  userId,
  foods,
  customMeasures,
  editingRecipe = null,
  onClose,
  onSaved,
  onDeleted,
}: RecipeBuilderSheetProps) {
  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={editingRecipe ? 'Edit recipe' : 'Build recipe'}
      subtitle="Combine ingredients into a single reusable item"
    >
      {open && (
        <RecipeBuilderForm
          key={editingRecipe?.id ?? 'new-recipe'}
          userId={userId}
          foods={foods}
          customMeasures={customMeasures}
          editingRecipe={editingRecipe}
          onClose={onClose}
          onSaved={onSaved}
          onDeleted={onDeleted}
        />
      )}
    </BottomSheet>
  )
}

function RecipeBuilderForm({
  userId,
  foods,
  customMeasures,
  editingRecipe,
  onClose,
  onSaved,
  onDeleted,
}: {
  userId: string
  foods: DietFood[]
  customMeasures: CustomMeasures
  editingRecipe: DietRecipe | null
  onClose: () => void
  onSaved: (recipe: DietRecipe) => void
  onDeleted?: (recipeId: string) => void
}) {
  const [title, setTitle] = useState(editingRecipe?.title ?? '')
  const [servings, setServings] = useState(
    editingRecipe?.servings ? String(editingRecipe.servings) : '1',
  )
  const [unitLabel, setUnitLabel] = useState(editingRecipe?.unit_label ?? 'serving')
  const [ingredients, setIngredients] = useState<RecipeIngredient[]>(
    editingRecipe?.ingredients ?? [],
  )
  const [searchQuery, setSearchQuery] = useState('')
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const matchingFoods = useMemo(() => {
    if (!searchQuery.trim()) return []
    return rankLayer1Items({
      foods,
      recipes: [],
      query: searchQuery,
      mealSlot: 'lunch',
      recentFreq: {},
      filter: 'all',
    }).slice(0, 6)
  }, [foods, searchQuery])

  const totals = useMemo(
    () =>
      ingredients.reduce(
        (acc, ing) => addNutrients(acc, ing.nutrients),
        { ...EMPTY_NUTRIENTS },
      ),
    [ingredients],
  )

  const servingCount = Math.max(0.25, safeNum(servings) || 1)
  const perServing = useMemo(
    () => scaleNutrients(totals, servingCount, 1),
    [servingCount, totals],
  )

  const addIngredient = (food: DietFood) => {
    const unit = getDefaultUnit(food.units)
    const { grams_equiv, nutrients } = computeFoodNutrients(
      food.per_100g,
      1,
      unit,
      customMeasures,
    )
    setIngredients((prev) => [
      ...prev,
      {
        id: generateId(),
        food_id: food.id,
        name: food.name,
        quantity: 1,
        unit: unit.label,
        grams_equiv,
        per_100g: normalizeNutrients(food.per_100g),
        units: food.units,
        nutrients,
      },
    ])
    setSearchQuery('')
  }

  const updateIngredient = (
    id: string,
    nextQtyRaw: number,
    nextUnitLabel?: string,
  ) => {
    setIngredients((prev) =>
      prev.map((ing) => {
        if (ing.id !== id) return ing
        const targetLabel = nextUnitLabel ?? ing.unit
        const unitObj =
          ing.units.find((u) => u.label === targetLabel) ??
          ing.units[0] ?? { label: targetLabel, grams: 1 }
        const qty = Math.max(0.1, safeNum(nextQtyRaw))
        const { grams_equiv, nutrients } = computeFoodNutrients(
          ing.per_100g,
          qty,
          unitObj,
          customMeasures,
        )
        return {
          ...ing,
          quantity: qty,
          unit: unitObj.label,
          grams_equiv,
          nutrients,
        }
      }),
    )
  }

  const removeIngredient = (id: string) => {
    setIngredients((prev) => prev.filter((ing) => ing.id !== id))
  }

  const handleSave = async () => {
    if (saving) return
    const trimmed = title.trim()
    if (!trimmed) {
      setError('Enter a recipe title.')
      return
    }
    if (ingredients.length === 0) {
      setError('Add at least one ingredient.')
      return
    }

    setSaving(true)
    setError(null)
    try {
      const saved = await upsertRecipe({
        id: editingRecipe?.id,
        userId,
        title: trimmed,
        ingredients,
        servings: servingCount,
        unitLabel: unitLabel.trim() || 'serving',
        computedTotals: {
          calories: Number(totals.calories.toFixed(1)),
          protein_g: Number(totals.protein_g.toFixed(1)),
          carbs_g: Number(totals.carbs_g.toFixed(1)),
          fat_g: Number(totals.fat_g.toFixed(1)),
          fiber_g: Number(totals.fiber_g.toFixed(1)),
        },
      })
      onSaved(saved)
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save recipe.')
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async () => {
    if (!editingRecipe || deleting) return
    setDeleting(true)
    try {
      await deleteRecipe(userId, editingRecipe.id)
      onDeleted?.(editingRecipe.id)
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete recipe.')
    } finally {
      setDeleting(false)
    }
  }

  return (
    <div className="space-y-4">
      <label className="block">
        <span className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
          Recipe title
        </span>
        <input
          type="text"
          placeholder="e.g. Post-Workout Shake, Paneer Oats Bowl"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
        />
      </label>

      <div className="grid grid-cols-2 gap-2.5">
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
            Yield (servings)
          </span>
          <input
            type="number"
            inputMode="decimal"
            min="0.5"
            step="0.5"
            value={servings}
            onChange={(e) => setServings(e.target.value)}
            className="tabular-nums w-full rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
          />
        </label>

        <label className="block">
          <span className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
            Unit label
          </span>
          <select
            value={unitLabel}
            onChange={(e) => setUnitLabel(e.target.value)}
            className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
          >
            {UNIT_LABELS.map((u) => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* Ingredient search */}
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)] p-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Add ingredient (e.g. whey, banana, doodh)..."
            className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] py-2 pl-9 pr-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
          />
        </div>

        {matchingFoods.length > 0 && (
          <ul className="mt-2 divide-y divide-[var(--border)] rounded-xl border border-[var(--border)] bg-[var(--surface)]">
            {matchingFoods.map((cand) => {
              if (cand.kind !== 'food') return null
              return (
                <li key={cand.id}>
                  <button
                    type="button"
                    onClick={() => addIngredient(cand.item)}
                    className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-[var(--surface-subtle)]"
                  >
                    <span className="truncate font-medium text-[var(--text-primary)]">
                      {cand.item.name}
                    </span>
                    <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-[var(--accent-text)]">
                      <Plus className="h-3 w-3" />
                      Add
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}

        {/* Ingredient list */}
        {ingredients.length > 0 ? (
          <ul className="mt-3 space-y-2">
            {ingredients.map((ing) => (
              <li
                key={ing.id}
                className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs font-medium text-[var(--text-primary)]">
                    {ing.name}
                  </span>
                  <button
                    type="button"
                    onClick={() => removeIngredient(ing.id)}
                    aria-label={`Remove ${ing.name}`}
                    className="text-[var(--text-muted)] hover:text-[var(--warn)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="mt-2 flex items-center gap-2">
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0.1"
                    step="0.25"
                    value={ing.quantity}
                    onChange={(e) => updateIngredient(ing.id, safeNum(e.target.value))}
                    className="tabular-nums w-16 rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-2 py-1 text-center text-xs text-[var(--text-primary)]"
                  />
                  <select
                    value={ing.unit}
                    onChange={(e) =>
                      updateIngredient(ing.id, ing.quantity, e.target.value)
                    }
                    className="min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-2 py-1 text-xs text-[var(--text-primary)]"
                  >
                    {ing.units.map((u) => (
                      <option key={u.label} value={u.label}>
                        {u.label}
                      </option>
                    ))}
                  </select>
                  <span className="tabular-nums shrink-0 text-[11px] font-medium text-[var(--text-secondary)]">
                    {formatKcal(ing.nutrients.calories)} kcal
                  </span>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-center text-[11px] text-[var(--text-muted)]">
            Search above to add ingredients.
          </p>
        )}
      </div>

      {/* Live preview */}
      <div className="grid grid-cols-2 gap-2.5 rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)] p-3.5">
        <div>
          <p className="text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
            Total batch
          </p>
          <p className="tabular-nums mt-0.5 text-sm font-semibold text-[var(--text-primary)]">
            {formatKcal(totals.calories)} kcal
          </p>
          <p className="tabular-nums text-[10px] text-[var(--text-muted)]">
            P {formatGrams(totals.protein_g)}g · C {formatGrams(totals.carbs_g)}g · F{' '}
            {formatGrams(totals.fat_g)}g
          </p>
        </div>
        <div>
          <p className="text-[10px] font-medium uppercase tracking-wider text-[var(--accent-text)]">
            Per 1 {unitLabel}
          </p>
          <p className="tabular-nums mt-0.5 text-sm font-semibold text-[var(--text-primary)]">
            {formatKcal(perServing.calories)} kcal
          </p>
          <p className="tabular-nums text-[10px] text-[var(--text-muted)]">
            P {formatGrams(perServing.protein_g)}g · C {formatGrams(perServing.carbs_g)}g
            · F {formatGrams(perServing.fat_g)}g
          </p>
        </div>
      </div>

      {error && (
        <p
          role="alert"
          className="rounded-xl border border-[var(--warn)]/30 bg-[var(--warn-soft)] px-3 py-2 text-xs text-[var(--warn)]"
        >
          {error}
        </p>
      )}

      <div className="flex items-center gap-2">
        {editingRecipe && (
          <button
            type="button"
            disabled={deleting}
            onClick={() => {
              void handleDelete()
            }}
            className="inline-flex items-center justify-center rounded-xl border border-[var(--border)] px-3.5 py-3 text-xs font-medium text-[var(--warn)] hover:bg-[var(--warn-soft)] disabled:opacity-50"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            void handleSave()
          }}
          disabled={saving}
          className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-3 text-sm font-semibold text-[#062118] transition-all hover:brightness-105 active:scale-[0.99] disabled:opacity-60"
        >
          {saving ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Saving...
            </>
          ) : editingRecipe ? (
            'Update recipe'
          ) : (
            'Save recipe'
          )}
        </button>
      </div>
    </div>
  )
}
