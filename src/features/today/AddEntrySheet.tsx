import { Loader2 } from 'lucide-react'
import { useState } from 'react'
import { BottomSheet } from '../../components/BottomSheet'
import { MEAL_SLOTS } from '../../lib/meals'
import { safeNum } from '../../lib/nutrition'
import type { MealSlot, NutrientValues } from '../../types/database'

interface AddEntrySheetProps {
  open: boolean
  initialSlot: MealSlot
  logDate: string
  onClose: () => void
  onSubmit: (payload: {
    mealSlot: MealSlot
    title: string
    quantity: number
    unit: string
    isOutside: boolean
    isEaten: boolean
    nutrients: NutrientValues
  }) => Promise<void>
}

export function AddEntrySheet({
  open,
  initialSlot,
  logDate,
  onClose,
  onSubmit,
}: AddEntrySheetProps) {
  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="Add meal item"
      subtitle={`Logging for ${logDate}`}
    >
      {open && (
        <AddEntryForm
          key={`${logDate}-${initialSlot}`}
          initialSlot={initialSlot}
          onClose={onClose}
          onSubmit={onSubmit}
        />
      )}
    </BottomSheet>
  )
}

function AddEntryForm({
  initialSlot,
  onClose,
  onSubmit,
}: {
  initialSlot: MealSlot
  onClose: () => void
  onSubmit: AddEntrySheetProps['onSubmit']
}) {
  const [title, setTitle] = useState('')
  const [mealSlot, setMealSlot] = useState<MealSlot>(initialSlot)
  const [quantity, setQuantity] = useState('1')
  const [unit, setUnit] = useState('serving')
  const [isOutside, setIsOutside] = useState(false)
  const [isEaten, setIsEaten] = useState(true)
  const [calories, setCalories] = useState('')
  const [protein, setProtein] = useState('')
  const [carbs, setCarbs] = useState('')
  const [fat, setFat] = useState('')
  const [fiber, setFiber] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleSave = async () => {
    if (saving) return
    const trimmed = title.trim()
    if (!trimmed) {
      setError('Enter an item name.')
      return
    }
    const qty = safeNum(quantity)
    setSaving(true)
    setError(null)
    try {
      await onSubmit({
        mealSlot,
        title: trimmed,
        quantity: qty > 0 ? qty : 1,
        unit: unit.trim() || 'serving',
        isOutside,
        isEaten,
        nutrients: {
          calories: safeNum(calories),
          protein_g: safeNum(protein),
          carbs_g: safeNum(carbs),
          fat_g: safeNum(fat),
          fiber_g: safeNum(fiber),
        },
      })
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add item.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-4">
      <label className="block">
        <span className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
          Item title
        </span>
        <input
          type="text"
          autoFocus
          placeholder="e.g. Paneer Bhurji, 2 Roti, Whey Shake"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              void handleSave()
            }
          }}
          className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
        />
      </label>

      <label className="block">
        <span className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
          Meal slot
        </span>
        <select
          value={mealSlot}
          onChange={(e) => setMealSlot(e.target.value as MealSlot)}
          className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2.5 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
        >
          {MEAL_SLOTS.map((slot) => (
            <option key={slot.id} value={slot.id}>
              {slot.label}
            </option>
          ))}
        </select>
      </label>

      <div className="grid grid-cols-2 gap-2.5">
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
            Quantity
          </span>
          <input
            type="number"
            inputMode="decimal"
            step="0.25"
            min="0.1"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            className="tabular-nums w-full rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
            Unit
          </span>
          <input
            type="text"
            placeholder="roti, bowl, g, scoop"
            value={unit}
            onChange={(e) => setUnit(e.target.value)}
            className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
          />
        </label>
      </div>

      <div>
        <span className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
          Nutrition (optional — full Indian DB search arrives in Phase 3)
        </span>
        <div className="grid grid-cols-5 gap-1.5">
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
                className="tabular-nums w-full rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-2 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
              />
            </label>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setIsEaten((prev) => !prev)}
          className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
            isEaten
              ? 'border-[var(--accent)]/40 bg-[var(--accent-soft)] text-[var(--accent-text)]'
              : 'border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-secondary)]'
          }`}
        >
          {isEaten ? 'Mark as Eaten' : 'Save as Planned'}
        </button>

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
            Adding...
          </>
        ) : (
          'Add item'
        )}
      </button>
    </div>
  )
}
