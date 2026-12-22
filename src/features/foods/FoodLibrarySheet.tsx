import { ChefHat, Pencil, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { BottomSheet } from '../../components/BottomSheet'
import { deleteUserFood } from '../../lib/data'
import { formatGrams, formatKcal } from '../../lib/nutrition'
import type { DietFood, DietRecipe } from '../../types/database'

interface FoodLibrarySheetProps {
  open: boolean
  userId: string
  foods: DietFood[]
  recipes: DietRecipe[]
  onClose: () => void
  onAddCustomFood: () => void
  onEditCustomFood: (food: DietFood) => void
  onFoodDeleted: (foodId: string) => void
  onAddRecipe: () => void
  onEditRecipe: (recipe: DietRecipe) => void
}

export function FoodLibrarySheet({
  open,
  userId,
  foods,
  recipes,
  onClose,
  onAddCustomFood,
  onEditCustomFood,
  onFoodDeleted,
  onAddRecipe,
  onEditRecipe,
}: FoodLibrarySheetProps) {
  const [tab, setTab] = useState<'recipes' | 'custom'>('recipes')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const customFoods = foods.filter((f) => f.user_id !== null)
  const starterCount = foods.filter((f) => f.user_id === null).length

  const handleDeleteFood = async (food: DietFood) => {
    if (busyId) return
    setBusyId(food.id)
    setError(null)
    try {
      await deleteUserFood(userId, food.id)
      onFoodDeleted(food.id)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete food.')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="Food library & recipes"
      subtitle={`${starterCount} starter foods available · Manage personal items`}
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-1 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] p-1">
          <button
            type="button"
            onClick={() => setTab('recipes')}
            className={`rounded-lg py-2 text-xs font-medium ${
              tab === 'recipes'
                ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                : 'text-[var(--text-muted)]'
            }`}
          >
            Recipes ({recipes.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('custom')}
            className={`rounded-lg py-2 text-xs font-medium ${
              tab === 'custom'
                ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                : 'text-[var(--text-muted)]'
            }`}
          >
            Custom foods ({customFoods.length})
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

        {tab === 'recipes' ? (
          <div className="space-y-2.5">
            <button
              type="button"
              onClick={onAddRecipe}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-[var(--accent-soft)] py-2.5 text-xs font-semibold text-[var(--accent-text)] active:scale-[0.99]"
            >
              <Plus className="h-3.5 w-3.5" />
              Build new recipe
            </button>

            {recipes.length === 0 ? (
              <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)] p-5 text-center">
                <ChefHat className="mx-auto h-5 w-5 text-[var(--text-muted)]" />
                <p className="mt-2 text-xs text-[var(--text-secondary)]">
                  No recipes saved yet. Group shakes or meals to log in one tap.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-[var(--border)] rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3">
                {recipes.map((recipe) => {
                  const perServingKcal =
                    (recipe.computed_totals.calories ?? 0) / (recipe.servings || 1)
                  const perServingP =
                    (recipe.computed_totals.protein_g ?? 0) / (recipe.servings || 1)
                  return (
                    <li
                      key={recipe.id}
                      className="flex items-center justify-between gap-2 py-3"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                          {recipe.title}
                        </p>
                        <p className="tabular-nums text-[11px] text-[var(--text-muted)]">
                          1 {recipe.unit_label} · {formatKcal(perServingKcal)} kcal ·{' '}
                          {formatGrams(perServingP)}g P
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onEditRecipe(recipe)}
                        aria-label={`Edit ${recipe.title}`}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--surface)] hover:text-[var(--text-primary)]"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        ) : (
          <div className="space-y-2.5">
            <button
              type="button"
              onClick={onAddCustomFood}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-[var(--accent-soft)] py-2.5 text-xs font-semibold text-[var(--accent-text)] active:scale-[0.99]"
            >
              <Plus className="h-3.5 w-3.5" />
              Add custom food
            </button>

            {customFoods.length === 0 ? (
              <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)] p-5 text-center">
                <p className="text-xs text-[var(--text-secondary)]">
                  Custom foods and saved online products will appear here.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-[var(--border)] rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3">
                {customFoods.map((food) => (
                  <li
                    key={food.id}
                    className="flex items-center justify-between gap-2 py-3"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                        {food.name}
                      </p>
                      <p className="tabular-nums text-[11px] text-[var(--text-muted)]">
                        {formatKcal(food.per_100g.calories)} kcal / 100g · P{' '}
                        {formatGrams(food.per_100g.protein_g)}g
                        {food.source === 'open_food_facts'
                          ? ' · OFF'
                          : food.source === 'usda'
                            ? ' · USDA'
                            : ''}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onEditCustomFood(food)}
                        aria-label={`Edit ${food.name}`}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--surface)] hover:text-[var(--text-primary)]"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={busyId === food.id}
                        onClick={() => {
                          void handleDeleteFood(food)
                        }}
                        aria-label={`Delete ${food.name}`}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--warn-soft)] hover:text-[var(--warn)] disabled:opacity-40"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </BottomSheet>
  )
}
