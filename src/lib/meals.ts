import type { MealSlot } from '../types/database'

export interface MealSlotMeta {
  id: MealSlot
  label: string
  shortLabel: string
  hourRange: [number, number]
}

export const MEAL_SLOTS: readonly MealSlotMeta[] = [
  { id: 'breakfast', label: 'Breakfast', shortLabel: 'Breakfast', hourRange: [5, 11] },
  { id: 'lunch', label: 'Lunch', shortLabel: 'Lunch', hourRange: [11, 16] },
  { id: 'snack', label: 'Snacks / Pre-Workout', shortLabel: 'Snacks', hourRange: [16, 19] },
  { id: 'dinner', label: 'Post-Workout / Dinner', shortLabel: 'Dinner', hourRange: [19, 23] },
  { id: 'other', label: 'Extra / Notes', shortLabel: 'Extra', hourRange: [23, 5] },
] as const

export function getMealSlotLabel(slot: string): string {
  return MEAL_SLOTS.find((m) => m.id === slot)?.label ?? 'Extra / Notes'
}

export function normalizeMealSlot(slot: string | null | undefined): MealSlot {
  if (
    slot === 'breakfast' ||
    slot === 'lunch' ||
    slot === 'snack' ||
    slot === 'dinner' ||
    slot === 'other'
  ) {
    return slot
  }
  return 'other'
}

/** Picks the most relevant meal slot to expand by default for the local hour. */
export function getActiveMealSlotForHour(hour: number = new Date().getHours()): MealSlot {
  if (hour >= 5 && hour < 11) return 'breakfast'
  if (hour >= 11 && hour < 16) return 'lunch'
  if (hour >= 16 && hour < 19) return 'snack'
  if (hour >= 19 && hour < 23) return 'dinner'
  return 'other'
}

/** Generates a client-side UUID v4 (uses crypto.randomUUID when available). */
export function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    const v = c === 'x' ? r : (r & 0x3) | 0x8
    return v.toString(16)
  })
}

/** Safe optional haptic tap on supported mobile devices. */
export function gentleHaptic(ms = 10): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(ms)
    }
  } catch {
    // Silently ignore unsupported or blocked vibration calls.
  }
}
