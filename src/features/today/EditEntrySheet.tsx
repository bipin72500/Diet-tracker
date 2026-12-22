import { Loader2, Minus, Plus, Trash2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { BottomSheet } from '../../components/BottomSheet'
import { MEAL_SLOTS, normalizeMealSlot } from '../../lib/meals'
import { normalizeNutrients, safeNum, scaleNutrients } from '../../lib/nutrition'
import type { DietEntry, MealSlot, NutrientValues } from '../../types/database'

interface EditEntrySheetProps {
  entry: DietEntry | null
  onClose: () => void
  onSave: (
    entryId: string,
    patch: {
      title: string
      meal_slot: MealSlot
      quantity: number
      unit: string
      is_outside: boolean
      nutrients: NutrientValues
    },
  ) => Promise<void>
  onDelete: (entry: DietEntry) => void
}

export function EditEntrySheet({
  entry,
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
  onClose,
  onSave,
  onDelete,
}: {
  entry: DietEntry
  onClose: () => void
  onSave: EditEntrySheetProps['onSave']
  onDelete: EditEntrySheetProps['onDelete']
}) {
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
  const [nutrients, setNutrients] = useState<NutrientValues>(() =>
    normalizeNutrients(entry.nutrients),
  )
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const applyQuantityScale = (nextQtyRaw: number) => {
    const nextQty = Math.max(0.25, Math.round(nextQtyRaw * 100) / 100)
    setQuantity(String(nextQty))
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
    const current = safeNum(quantity) || 1
    applyQuantityScale(Math.max(0.25, current + delta))
  }

  const handleMacroInput = (key: keyof NutrientValues, raw: string) => {
    const nextVal = safeNum(raw)
    setNutrients((prev) => {
      const updated = { ...prev, [key]: nextVal }
      // Reset scaling base when user explicitly edits macro numbers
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
    const qty = safeNum(quantity)
    setSaving(true)
    setError(null)
    try {
      await onSave(entry.id, {
        title: trimmed,
        meal_slot: mealSlot,
        quantity: qty > 0 ? qty : 1,
        unit: unit.trim() || 'serving',
        is_outside: isOutside,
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

      {/* Quantity stepper with proportional macro scaling */}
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
                if (parsed > 0 && baseQtyRef.current > 0) {
                  setNutrients(
                    scaleNutrients(
                      baseNutrientsRef.current,
                      baseQtyRef.current,
                      parsed,
                    ),
                  )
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

      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setIsOutside((prev) => !prev)}
          className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
            isOutside
              ? 'border-[var(--warn)]/40 bg-[var(--warn-soft)] text-[var(--warn)]'
              : 'border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-secondary)]'
          }`}
        >
          {isOutside ? 'Bahar (Outside)' : 'Ghar (Home)'}
        </button>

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
