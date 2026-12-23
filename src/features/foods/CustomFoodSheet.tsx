import { AlertTriangle, Loader2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { BottomSheet } from '../../components/BottomSheet'
import { upsertUserFood } from '../../lib/data'
import { normalizeQuery } from '../../lib/foodSearch'
import { CUSTOM_UNIT_PRESETS } from '../../lib/foodUnits'
import { safeNum } from '../../lib/nutrition'
import type { DietFood, FoodState } from '../../types/database'

interface CustomFoodSheetProps {
  open: boolean
  userId: string
  initialName?: string
  editingFood?: DietFood | null
  existingFoods?: readonly DietFood[]
  onClose: () => void
  onSaved: (food: DietFood) => void
}

function findSimilarFood(
  rawName: string,
  foods: readonly DietFood[],
  excludeId?: string,
): DietFood | null {
  const norm = normalizeQuery(rawName)
  if (norm.length < 3) return null
  const tokens = new Set(norm.split(' ').filter((t) => t.length >= 2))

  let best: { food: DietFood; score: number } | null = null
  for (const food of foods) {
    if (excludeId && food.id === excludeId) continue
    const candNorm = normalizeQuery(food.name)
    if (!candNorm) continue
    let score = 0
    if (candNorm === norm) {
      score = 1
    } else if (norm.length >= 4 && (candNorm.includes(norm) || norm.includes(candNorm))) {
      score = 0.85
    } else if (tokens.size > 0) {
      const candTokens = new Set(candNorm.split(' ').filter((t) => t.length >= 2))
      let shared = 0
      for (const t of tokens) {
        if (candTokens.has(t)) shared += 1
      }
      const union = new Set([...tokens, ...candTokens]).size
      if (union > 0) score = shared / union
    }
    if (score >= 0.65 && (!best || score > best.score)) {
      best = { food, score }
    }
  }
  return best?.food ?? null
}

export function CustomFoodSheet({
  open,
  userId,
  initialName = '',
  editingFood = null,
  existingFoods = [],
  onClose,
  onSaved,
}: CustomFoodSheetProps) {
  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={editingFood ? 'Edit custom food' : 'Quick custom food'}
      subtitle="Saved privately to your library for instant search"
    >
      {open && (
        <CustomFoodForm
          key={editingFood?.id ?? `new-${initialName}`}
          userId={userId}
          initialName={initialName}
          editingFood={editingFood}
          existingFoods={existingFoods}
          onClose={onClose}
          onSaved={onSaved}
        />
      )}
    </BottomSheet>
  )
}

function CustomFoodForm({
  userId,
  initialName,
  editingFood,
  existingFoods,
  onClose,
  onSaved,
}: {
  userId: string
  initialName: string
  editingFood: DietFood | null
  existingFoods: readonly DietFood[]
  onClose: () => void
  onSaved: (food: DietFood) => void
}) {
  const defaultUnit = editingFood?.units?.[0]
  const [name, setName] = useState(editingFood?.name ?? initialName)
  const [aliases, setAliases] = useState(
    editingFood?.hinglish_aliases?.join(', ') ?? '',
  )
  const [state, setState] = useState<FoodState>(() => {
    const s = editingFood?.default_state
    if (s === 'raw' || s === 'cooked' || s === 'liquid') return s
    return 'ready'
  })
  const [unitPreset, setUnitPreset] = useState<string>('serving')
  const [servingGrams, setServingGrams] = useState(
    defaultUnit && defaultUnit.grams > 1 ? String(defaultUnit.grams) : '100',
  )
  const [entryMode, setEntryMode] = useState<'per_100g' | 'per_serving'>('per_100g')

  const [calories, setCalories] = useState(
    editingFood?.per_100g.calories ? String(editingFood.per_100g.calories) : '',
  )
  const [protein, setProtein] = useState(
    editingFood?.per_100g.protein_g ? String(editingFood.per_100g.protein_g) : '',
  )
  const [carbs, setCarbs] = useState(
    editingFood?.per_100g.carbs_g ? String(editingFood.per_100g.carbs_g) : '',
  )
  const [fat, setFat] = useState(
    editingFood?.per_100g.fat_g ? String(editingFood.per_100g.fat_g) : '',
  )
  const [fiber, setFiber] = useState(
    editingFood?.per_100g.fiber_g ? String(editingFood.per_100g.fiber_g) : '',
  )

  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const similarFood = useMemo(
    () => (editingFood ? null : findSimilarFood(name, existingFoods)),
    [editingFood, existingFoods, name],
  )

  const handleSave = async () => {
    if (saving) return
    const trimmed = name.trim()
    if (!trimmed) {
      setError('Enter a food name.')
      return
    }
    const grams = Math.max(1, safeNum(servingGrams) || 100)
    const factor = entryMode === 'per_serving' ? 100 / grams : 1

    const preset =
      CUSTOM_UNIT_PRESETS.find((p) => p.id === unitPreset) ?? CUSTOM_UNIT_PRESETS[0]
    const units = editingFood ? editingFood.units : preset.buildUnits(grams)

    setSaving(true)
    setError(null)
    try {
      const saved = await upsertUserFood({
        id: editingFood?.id,
        userId,
        name: trimmed,
        hinglishAliases: aliases
          .split(',')
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean),
        category: editingFood?.category ?? 'custom',
        defaultState: state,
        per100g: {
          calories: Number((safeNum(calories) * factor).toFixed(1)),
          protein_g: Number((safeNum(protein) * factor).toFixed(1)),
          carbs_g: Number((safeNum(carbs) * factor).toFixed(1)),
          fat_g: Number((safeNum(fat) * factor).toFixed(1)),
          fiber_g: Number((safeNum(fiber) * factor).toFixed(1)),
        },
        units,
        source: editingFood?.source ?? 'custom',
      })
      onSaved(saved)
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save food.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-4">
      <label className="block">
        <span className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
          Food name
        </span>
        <input
          type="text"
          autoFocus
          placeholder="e.g. Mom's Khichdi, Amul High Protein Lassi"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
        />
      </label>

      {similarFood && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-xl border border-[var(--warn)]/30 bg-[var(--warn-soft)] px-3 py-2 text-[11px] text-[var(--warn)]"
        >
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="font-medium leading-snug">
              Similar food exists: <span className="font-semibold">{similarFood.name}</span>
            </p>
            <p className="mt-0.5 opacity-85">
              Use the existing item ({Math.round(similarFood.per_100g.calories ?? 0)} kcal/100g) or save anyway.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 rounded-lg bg-[var(--surface)] px-2 py-1 text-[10px] font-semibold text-[var(--text-primary)]"
          >
            Close
          </button>
        </div>
      )}

      <label className="block">
        <span className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
          Hinglish aliases (optional, comma separated)
        </span>
        <input
          type="text"
          placeholder="e.g. protein lassi, amul dahi"
          value={aliases}
          onChange={(e) => setAliases(e.target.value)}
          className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3.5 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
        />
      </label>

      <div className="grid grid-cols-2 gap-2.5">
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
            State
          </span>
          <select
            value={state}
            onChange={(e) => setState(e.target.value as FoodState)}
            className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
          >
            <option value="ready">Ready / Packaged</option>
            <option value="cooked">Cooked dish</option>
            <option value="raw">Raw ingredient</option>
            <option value="liquid">Liquid / Drink</option>
          </select>
        </label>

        {!editingFood && (
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
              Default unit
            </span>
            <select
              value={unitPreset}
              onChange={(e) => setUnitPreset(e.target.value)}
              className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
            >
              {CUSTOM_UNIT_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {/* Mode toggle: per 100g vs per serving */}
      <div className="space-y-2 rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)] p-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--surface)] p-0.5">
            <button
              type="button"
              onClick={() => setEntryMode('per_100g')}
              className={`rounded-md px-2.5 py-1 text-[11px] font-medium ${
                entryMode === 'per_100g'
                  ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                  : 'text-[var(--text-muted)]'
              }`}
            >
              Per 100g / ml
            </button>
            <button
              type="button"
              onClick={() => setEntryMode('per_serving')}
              className={`rounded-md px-2.5 py-1 text-[11px] font-medium ${
                entryMode === 'per_serving'
                  ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                  : 'text-[var(--text-muted)]'
              }`}
            >
              Per serving
            </button>
          </div>

          <label className="flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
            <span>Size</span>
            <input
              type="number"
              inputMode="decimal"
              min={1}
              value={servingGrams}
              onChange={(e) => setServingGrams(e.target.value)}
              className="tabular-nums w-14 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-center text-xs text-[var(--text-primary)]"
            />
            <span>g</span>
          </label>
        </div>

        <div className="grid grid-cols-5 gap-1.5 pt-1">
          {[
            { label: 'kcal', value: calories, set: setCalories },
            { label: 'P (g)', value: protein, set: setProtein },
            { label: 'C (g)', value: carbs, set: setCarbs },
            { label: 'F (g)', value: fat, set: setFat },
            { label: 'Fib', value: fiber, set: setFiber },
          ].map((field) => (
            <label key={field.label} className="block">
              <span className="mb-1 block text-[10px] text-[var(--text-muted)]">
                {field.label}
              </span>
              <input
                type="number"
                inputMode="decimal"
                min={0}
                placeholder="0"
                value={field.value}
                onChange={(e) => field.set(e.target.value)}
                className="tabular-nums w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
              />
            </label>
          ))}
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
        ) : editingFood ? (
          'Update food'
        ) : (
          'Save food'
        )}
      </button>
    </div>
  )
}
