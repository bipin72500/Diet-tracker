import { ArrowDown, ArrowUp, Dumbbell, Leaf, Loader2, Pencil, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { BottomSheet } from '../../components/BottomSheet'
import { upsertDefaultPlanSlot } from '../../lib/data'
import { generateId, MEAL_SLOTS } from '../../lib/meals'
import { formatEntrySubtitle, formatKcal, safeNum } from '../../lib/nutrition'
import type {
  DayType,
  DefaultPlanItem,
  DietDefaultPlan,
  MealSlot,
} from '../../types/database'

interface DefaultPlanSheetProps {
  open: boolean
  onClose: () => void
  userId: string
  plans: DietDefaultPlan[]
  onPlanUpdated: (updated: DietDefaultPlan) => void
  onPickFoodForSlot?: (planType: DayType, slot: MealSlot) => void
}

interface ItemDraft {
  id: string | null
  title: string
  quantity: string
  unit: string
  is_outside: boolean
  calories: string
  protein_g: string
  carbs_g: string
  fat_g: string
  fiber_g: string
}

const emptyDraft = (): ItemDraft => ({
  id: null,
  title: '',
  quantity: '1',
  unit: 'serving',
  is_outside: false,
  calories: '',
  protein_g: '',
  carbs_g: '',
  fat_g: '',
  fiber_g: '',
})

export function DefaultPlanSheet({
  open,
  onClose,
  userId,
  plans,
  onPlanUpdated,
  onPickFoodForSlot,
}: DefaultPlanSheetProps) {
  const [planType, setPlanType] = useState<DayType>('workout')
  const [editingSlot, setEditingSlot] = useState<MealSlot | null>(null)
  const [draft, setDraft] = useState<ItemDraft>(emptyDraft)
  const [savingSlot, setSavingSlot] = useState<MealSlot | null>(null)
  const [error, setError] = useState<string | null>(null)

  const getSlotItems = (slot: MealSlot): DefaultPlanItem[] =>
    plans.find((p) => p.plan_type === planType && p.meal_slot === slot)?.items ?? []

  const commitSlotItems = async (slot: MealSlot, items: DefaultPlanItem[]) => {
    if (savingSlot) return
    setSavingSlot(slot)
    setError(null)
    try {
      const updated = await upsertDefaultPlanSlot({
        userId,
        planType,
        mealSlot: slot,
        items,
      })
      onPlanUpdated(updated)
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to save default plan item.',
      )
    } finally {
      setSavingSlot(null)
    }
  }

  const startAdd = (slot: MealSlot) => {
    if (onPickFoodForSlot) {
      onPickFoodForSlot(planType, slot)
      return
    }
    setEditingSlot(slot)
    setDraft(emptyDraft())
    setError(null)
  }

  const startEdit = (slot: MealSlot, item: DefaultPlanItem) => {
    setEditingSlot(slot)
    setDraft({
      id: item.id,
      title: item.title,
      quantity: String(item.quantity),
      unit: item.unit,
      is_outside: item.is_outside,
      calories: item.nutrients.calories ? String(item.nutrients.calories) : '',
      protein_g: item.nutrients.protein_g ? String(item.nutrients.protein_g) : '',
      carbs_g: item.nutrients.carbs_g ? String(item.nutrients.carbs_g) : '',
      fat_g: item.nutrients.fat_g ? String(item.nutrients.fat_g) : '',
      fiber_g: item.nutrients.fiber_g ? String(item.nutrients.fiber_g) : '',
    })
    setError(null)
  }

  const handleSaveDraft = async () => {
    if (!editingSlot) return
    const title = draft.title.trim()
    if (!title) {
      setError('Enter an item name.')
      return
    }
    const quantity = safeNum(draft.quantity)
    const nextItem: DefaultPlanItem = {
      id: draft.id ?? generateId(),
      title,
      quantity: quantity > 0 ? quantity : 1,
      unit: draft.unit.trim() || 'serving',
      is_outside: draft.is_outside,
      nutrients: {
        calories: safeNum(draft.calories),
        protein_g: safeNum(draft.protein_g),
        carbs_g: safeNum(draft.carbs_g),
        fat_g: safeNum(draft.fat_g),
        fiber_g: safeNum(draft.fiber_g),
      },
    }

    const current = getSlotItems(editingSlot)
    const nextItems = draft.id
      ? current.map((i) => (i.id === draft.id ? nextItem : i))
      : [...current, nextItem]

    await commitSlotItems(editingSlot, nextItems)
    setEditingSlot(null)
    setDraft(emptyDraft())
  }

  const handleRemove = async (slot: MealSlot, itemId: string) => {
    const nextItems = getSlotItems(slot).filter((i) => i.id !== itemId)
    await commitSlotItems(slot, nextItems)
  }

  const handleMove = async (slot: MealSlot, index: number, dir: -1 | 1) => {
    const current = [...getSlotItems(slot)]
    const target = index + dir
    if (target < 0 || target >= current.length) return
    const [item] = current.splice(index, 1)
    current.splice(target, 0, item)
    await commitSlotItems(slot, current)
  }

  return (
    <BottomSheet
      open={open}
      onClose={() => {
        setEditingSlot(null)
        onClose()
      }}
      title="Default meal plan"
      subtitle="Pre-fills untouched days as Planned items"
    >
      <div className="space-y-4">
        {/* Workout / Rest switcher */}
        <div className="grid grid-cols-2 gap-1 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] p-1">
          <button
            type="button"
            onClick={() => {
              setPlanType('workout')
              setEditingSlot(null)
            }}
            className={`theme-transition inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-medium ${
              planType === 'workout'
                ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
            }`}
          >
            <Dumbbell className="h-3.5 w-3.5" />
            Workout day
          </button>
          <button
            type="button"
            onClick={() => {
              setPlanType('rest')
              setEditingSlot(null)
            }}
            className={`theme-transition inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-medium ${
              planType === 'rest'
                ? 'bg-[var(--surface-elevated)] text-[var(--text-primary)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
            }`}
          >
            <Leaf className="h-3.5 w-3.5" />
            Rest day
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

        {/* 5 canonical meal slots */}
        <div className="space-y-3">
          {MEAL_SLOTS.map((slotMeta) => {
            const items = getSlotItems(slotMeta.id)
            const isEditingHere = editingSlot === slotMeta.id
            const isBusy = savingSlot === slotMeta.id

            return (
              <section
                key={slotMeta.id}
                className="rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)] p-3.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                      {slotMeta.label}
                    </h3>
                    {isBusy && (
                      <Loader2 className="h-3 w-3 animate-spin text-[var(--accent)]" />
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => startAdd(slotMeta.id)}
                    className="inline-flex items-center gap-1 rounded-lg bg-[var(--surface)] border border-[var(--border)] px-2 py-1 text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] active:scale-95"
                  >
                    <Plus className="h-3 w-3" />
                    Add
                  </button>
                </div>

                {items.length > 0 && (
                  <ul className="mt-2.5 divide-y divide-[var(--border)]">
                    {items.map((item, idx) => (
                      <li
                        key={item.id}
                        className="flex items-center justify-between gap-2 py-2"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-medium text-[var(--text-primary)]">
                            {item.title}
                          </p>
                          <p className="tabular-nums truncate text-[11px] text-[var(--text-muted)]">
                            {formatEntrySubtitle(item)} · {formatKcal(item.nutrients.calories)}{' '}
                            kcal
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-0.5">
                          <button
                            type="button"
                            onClick={() => {
                              void handleMove(slotMeta.id, idx, -1)
                            }}
                            disabled={idx === 0 || isBusy}
                            aria-label="Move up"
                            className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--surface-elevated)] disabled:opacity-30"
                          >
                            <ArrowUp className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              void handleMove(slotMeta.id, idx, 1)
                            }}
                            disabled={idx === items.length - 1 || isBusy}
                            aria-label="Move down"
                            className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--surface-elevated)] disabled:opacity-30"
                          >
                            <ArrowDown className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => startEdit(slotMeta.id, item)}
                            aria-label={`Edit ${item.title}`}
                            className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              void handleRemove(slotMeta.id, item.id)
                            }}
                            disabled={isBusy}
                            aria-label={`Remove ${item.title}`}
                            className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--warn-soft)] hover:text-[var(--warn)]"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}

                {items.length === 0 && !isEditingHere && (
                  <p className="mt-2 text-[11px] text-[var(--text-muted)]">
                    No default items yet.
                  </p>
                )}

                {isEditingHere && (
                  <div className="mt-3 space-y-2.5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] p-3">
                    <input
                      type="text"
                      placeholder="Item title (e.g. Oats + Whey)"
                      value={draft.title}
                      onChange={(e) =>
                        setDraft((prev) => ({ ...prev, title: e.target.value }))
                      }
                      className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="number"
                        inputMode="decimal"
                        step="0.25"
                        placeholder="Qty"
                        value={draft.quantity}
                        onChange={(e) =>
                          setDraft((prev) => ({ ...prev, quantity: e.target.value }))
                        }
                        className="tabular-nums w-full rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                      />
                      <input
                        type="text"
                        placeholder="Unit (roti, bowl, g)"
                        value={draft.unit}
                        onChange={(e) =>
                          setDraft((prev) => ({ ...prev, unit: e.target.value }))
                        }
                        className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                      />
                    </div>
                    <div className="grid grid-cols-5 gap-1.5">
                      {(
                        [
                          ['calories', 'kcal'],
                          ['protein_g', 'P'],
                          ['carbs_g', 'C'],
                          ['fat_g', 'F'],
                          ['fiber_g', 'Fib'],
                        ] as const
                      ).map(([field, label]) => (
                        <label key={field} className="block">
                          <span className="mb-0.5 block text-[10px] text-[var(--text-muted)]">
                            {label}
                          </span>
                          <input
                            type="number"
                            inputMode="decimal"
                            min={0}
                            value={draft[field]}
                            onChange={(e) =>
                              setDraft((prev) => ({
                                ...prev,
                                [field]: e.target.value,
                              }))
                            }
                            className="tabular-nums w-full rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-1.5 py-1 text-[11px] text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                          />
                        </label>
                      ))}
                    </div>

                    <div className="flex items-center justify-between pt-1">
                      <button
                        type="button"
                        onClick={() =>
                          setDraft((prev) => ({
                            ...prev,
                            is_outside: !prev.is_outside,
                          }))
                        }
                        className={`rounded-full border px-2.5 py-1 text-[11px] font-medium ${
                          draft.is_outside
                            ? 'border-[var(--warn)]/40 bg-[var(--warn-soft)] text-[var(--warn)]'
                            : 'border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-secondary)]'
                        }`}
                      >
                        {draft.is_outside ? 'Bahar (Outside)' : 'Ghar (Home)'}
                      </button>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setEditingSlot(null)}
                          className="rounded-lg px-2.5 py-1 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            void handleSaveDraft()
                          }}
                          disabled={isBusy}
                          className="rounded-lg bg-[var(--accent)] px-3 py-1 text-xs font-semibold text-[#062118] active:scale-95 disabled:opacity-60"
                        >
                          {draft.id ? 'Update' : 'Save'}
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </section>
            )
          })}
        </div>
      </div>
    </BottomSheet>
  )
}
