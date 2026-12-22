import type {
  DayType,
  DefaultPlanItem,
  DietDailyLog,
  DietDefaultPlan,
  DietEntry,
  DietProfile,
  MealSlot,
  ProfileCustomMeasures,
  SupplementConfig,
} from '../types/database'
import { generateId, normalizeMealSlot } from './meals'
import { normalizeNutrients, safeNum } from './nutrition'
import { supabase } from './supabase'

function requireClient() {
  if (!supabase) {
    throw new Error('Supabase client is not configured.')
  }
  return supabase
}

export function extractSupplements(profile: DietProfile | null): SupplementConfig[] {
  const raw = profile?.custom_measures?.supplements
  if (!Array.isArray(raw)) return []
  return raw
    .filter(
      (item): item is SupplementConfig =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof item.id === 'string' &&
        typeof item.label === 'string' &&
        item.label.trim().length > 0,
    )
    .map((item) => ({ id: item.id, label: item.label.trim() }))
}

function normalizePlanItems(raw: unknown): DefaultPlanItem[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => ({
      id: typeof item.id === 'string' && item.id.trim() ? item.id : generateId(),
      title: typeof item.title === 'string' ? item.title.trim() : 'Untitled item',
      quantity: safeNum(item.quantity) > 0 ? safeNum(item.quantity) : 1,
      unit: typeof item.unit === 'string' && item.unit.trim() ? item.unit.trim() : 'serving',
      is_outside: Boolean(item.is_outside),
      nutrients: normalizeNutrients(item.nutrients as Record<string, number> | undefined),
    }))
    .filter((item) => item.title.length > 0)
}

export async function fetchProfile(userId: string): Promise<DietProfile | null> {
  const client = requireClient()
  const { data, error } = await client
    .from('diet_profiles')
    .select('*')
    .eq('user_id', userId)
    .maybeSingle()

  if (error) throw error
  if (!data) return null
  return {
    ...(data as DietProfile),
    custom_measures:
      data.custom_measures && typeof data.custom_measures === 'object'
        ? (data.custom_measures as ProfileCustomMeasures)
        : {},
  }
}

export async function upsertProfile(
  payload: Omit<DietProfile, 'updated_at'>,
): Promise<DietProfile> {
  const client = requireClient()
  const { data, error } = await client
    .from('diet_profiles')
    .upsert(payload, { onConflict: 'user_id' })
    .select('*')
    .single()

  if (error) throw error
  return data as DietProfile
}

export async function fetchDefaultPlans(userId: string): Promise<DietDefaultPlan[]> {
  const client = requireClient()
  const { data, error } = await client
    .from('diet_default_plans')
    .select('*')
    .eq('user_id', userId)

  if (error) throw error
  return (data ?? []).map((row) => ({
    ...(row as DietDefaultPlan),
    plan_type: row.plan_type === 'rest' ? 'rest' : 'workout',
    meal_slot: normalizeMealSlot(row.meal_slot as string),
    items: normalizePlanItems(row.items),
  }))
}

export async function upsertDefaultPlanSlot(params: {
  userId: string
  planType: DayType
  mealSlot: MealSlot
  items: DefaultPlanItem[]
}): Promise<DietDefaultPlan> {
  const client = requireClient()
  const { data, error } = await client
    .from('diet_default_plans')
    .upsert(
      {
        id: generateId(),
        user_id: params.userId,
        plan_type: params.planType,
        meal_slot: params.mealSlot,
        items: params.items,
      },
      { onConflict: 'user_id,plan_type,meal_slot' },
    )
    .select('*')
    .single()

  if (error) throw error
  return {
    ...(data as DietDefaultPlan),
    plan_type: data.plan_type === 'rest' ? 'rest' : 'workout',
    meal_slot: normalizeMealSlot(data.meal_slot as string),
    items: normalizePlanItems(data.items),
  }
}

export async function fetchDailyLog(
  userId: string,
  logDate: string,
): Promise<DietDailyLog | null> {
  const client = requireClient()
  const { data, error } = await client
    .from('diet_daily_logs')
    .select('*')
    .eq('user_id', userId)
    .eq('log_date', logDate)
    .maybeSingle()

  if (error) throw error
  if (!data) return null
  return {
    ...(data as DietDailyLog),
    day_type: data.day_type === 'rest' ? 'rest' : 'workout',
    water_ml: safeNum(data.water_ml),
    bodyweight_kg:
      data.bodyweight_kg !== null && data.bodyweight_kg !== undefined
        ? Number(data.bodyweight_kg)
        : null,
    supplements_done:
      data.supplements_done && typeof data.supplements_done === 'object'
        ? (data.supplements_done as Record<string, boolean>)
        : {},
    daily_note: typeof data.daily_note === 'string' ? data.daily_note : null,
  }
}

export async function upsertDailyLog(params: {
  id?: string
  userId: string
  logDate: string
  dayType: DayType
  waterMl: number
  bodyweightKg: number | null
  supplementsDone: Record<string, boolean>
  dailyNote: string | null
}): Promise<DietDailyLog> {
  const client = requireClient()
  const { data, error } = await client
    .from('diet_daily_logs')
    .upsert(
      {
        id: params.id ?? generateId(),
        user_id: params.userId,
        log_date: params.logDate,
        day_type: params.dayType,
        water_ml: Math.max(0, Math.round(params.waterMl)),
        bodyweight_kg: params.bodyweightKg,
        supplements_done: params.supplementsDone,
        daily_note: params.dailyNote,
      },
      { onConflict: 'user_id,log_date' },
    )
    .select('*')
    .single()

  if (error) throw error
  return data as DietDailyLog
}

export async function fetchEntriesForDate(
  userId: string,
  logDate: string,
): Promise<DietEntry[]> {
  const client = requireClient()
  const { data, error } = await client
    .from('diet_entries')
    .select('*')
    .eq('user_id', userId)
    .eq('log_date', logDate)
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true })

  if (error) throw error
  return (data ?? []).map((row) => ({
    ...(row as DietEntry),
    meal_slot: normalizeMealSlot(row.meal_slot as string),
    quantity: safeNum(row.quantity) > 0 ? safeNum(row.quantity) : 1,
    is_eaten: Boolean(row.is_eaten),
    is_outside: Boolean(row.is_outside),
    nutrients: normalizeNutrients(row.nutrients as Record<string, number> | undefined),
  }))
}

/** Fetches active dots for the 7-day DayStrip (true if at least one entry is eaten/logged). */
export async function fetchActivityDotsForRange(
  userId: string,
  startDate: string,
  endDate: string,
): Promise<Record<string, boolean>> {
  const client = requireClient()
  const { data, error } = await client
    .from('diet_entries')
    .select('log_date, is_eaten')
    .eq('user_id', userId)
    .gte('log_date', startDate)
    .lte('log_date', endDate)

  if (error) throw error
  const dots: Record<string, boolean> = {}
  for (const row of data ?? []) {
    if (row.log_date && row.is_eaten) {
      dots[row.log_date as string] = true
    }
  }
  return dots
}

export async function insertEntries(
  entries: Array<{
    id: string
    user_id: string
    log_date: string
    meal_slot: MealSlot
    title: string
    quantity: number
    unit: string
    is_eaten: boolean
    is_outside: boolean
    source_tag: string
    nutrients: Record<string, number>
    sort_order: number
  }>,
): Promise<DietEntry[]> {
  if (entries.length === 0) return []
  const client = requireClient()
  const { data, error } = await client
    .from('diet_entries')
    .upsert(entries, { onConflict: 'id', ignoreDuplicates: true })
    .select('*')

  if (error) throw error
  return (data ?? []).map((row) => ({
    ...(row as DietEntry),
    meal_slot: normalizeMealSlot(row.meal_slot as string),
    nutrients: normalizeNutrients(row.nutrients as Record<string, number> | undefined),
  }))
}

export async function updateEntryById(
  userId: string,
  entryId: string,
  patch: Partial<{
    meal_slot: MealSlot
    title: string
    quantity: number
    unit: string
    is_eaten: boolean
    is_outside: boolean
    nutrients: Record<string, number>
    sort_order: number
  }>,
): Promise<DietEntry> {
  const client = requireClient()
  const { data, error } = await client
    .from('diet_entries')
    .update(patch)
    .eq('id', entryId)
    .eq('user_id', userId)
    .select('*')
    .single()

  if (error) throw error
  return {
    ...(data as DietEntry),
    meal_slot: normalizeMealSlot(data.meal_slot as string),
    nutrients: normalizeNutrients(data.nutrients as Record<string, number> | undefined),
  }
}

export async function deleteEntryById(
  userId: string,
  entryId: string,
): Promise<void> {
  const client = requireClient()
  const { error } = await client
    .from('diet_entries')
    .delete()
    .eq('id', entryId)
    .eq('user_id', userId)

  if (error) throw error
}
