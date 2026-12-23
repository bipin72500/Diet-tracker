import type {
  DayType,
  DefaultPlanItem,
  DietDailyLog,
  DietDefaultPlan,
  DietEntry,
  DietFood,
  DietProfile,
  DietRecipe,
  DietScanMemory,
  FoodState,
  FoodUnit,
  MealSlot,
  NutrientValues,
  ProfileCustomMeasures,
  RecipeIngredient,
  SupplementConfig,
} from '../types/database'
import { normalizeFoodUnits } from './foodUnits'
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
      food_id: typeof item.food_id === 'string' ? item.food_id : null,
      recipe_id: typeof item.recipe_id === 'string' ? item.recipe_id : null,
      grams_equiv:
        item.grams_equiv !== null && item.grams_equiv !== undefined
          ? safeNum(item.grams_equiv)
          : null,
      auto_oil_tsp:
        item.auto_oil_tsp !== null && item.auto_oil_tsp !== undefined
          ? safeNum(item.auto_oil_tsp)
          : null,
      source_tag: typeof item.source_tag === 'string' ? item.source_tag : 'default_plan',
    }))
    .filter((item) => item.title.length > 0)
}

function normalizeFoodRow(row: Record<string, unknown>): DietFood {
  return {
    id: String(row.id),
    user_id: typeof row.user_id === 'string' ? row.user_id : null,
    name: typeof row.name === 'string' ? row.name : 'Unnamed food',
    hinglish_aliases: Array.isArray(row.hinglish_aliases)
      ? row.hinglish_aliases.filter((a): a is string => typeof a === 'string')
      : [],
    category: typeof row.category === 'string' ? row.category : null,
    default_state: typeof row.default_state === 'string' ? row.default_state : null,
    per_100g: normalizeNutrients(row.per_100g as Record<string, number> | undefined),
    units: normalizeFoodUnits(row.units),
    source: typeof row.source === 'string' ? row.source : null,
    created_at: typeof row.created_at === 'string' ? row.created_at : '',
  }
}

function normalizeRecipeRow(row: Record<string, unknown>): DietRecipe {
  const rawIngredients = Array.isArray(row.ingredients) ? row.ingredients : []
  const ingredients: RecipeIngredient[] = rawIngredients
    .filter((i): i is Record<string, unknown> => Boolean(i && typeof i === 'object'))
    .map((i) => ({
      id: typeof i.id === 'string' ? i.id : generateId(),
      food_id: typeof i.food_id === 'string' ? i.food_id : null,
      name: typeof i.name === 'string' ? i.name : 'Ingredient',
      quantity: safeNum(i.quantity) > 0 ? safeNum(i.quantity) : 1,
      unit: typeof i.unit === 'string' ? i.unit : 'serving',
      grams_equiv: safeNum(i.grams_equiv),
      per_100g: normalizeNutrients(i.per_100g as Record<string, number> | undefined),
      units: normalizeFoodUnits(i.units),
      nutrients: normalizeNutrients(i.nutrients as Record<string, number> | undefined),
    }))

  return {
    id: String(row.id),
    user_id: String(row.user_id),
    title: typeof row.title === 'string' ? row.title : 'Untitled recipe',
    ingredients,
    servings: safeNum(row.servings) > 0 ? safeNum(row.servings) : 1,
    unit_label:
      typeof row.unit_label === 'string' && row.unit_label.trim()
        ? row.unit_label.trim()
        : 'serving',
    computed_totals: normalizeNutrients(
      row.computed_totals as Record<string, number> | undefined,
    ),
    created_at: typeof row.created_at === 'string' ? row.created_at : '',
    updated_at: typeof row.updated_at === 'string' ? row.updated_at : '',
  }
}

function normalizeEntryRow(row: Record<string, unknown>): DietEntry {
  return {
    ...(row as unknown as DietEntry),
    meal_slot: normalizeMealSlot(row.meal_slot as string),
    quantity: safeNum(row.quantity) > 0 ? safeNum(row.quantity) : 1,
    is_eaten: Boolean(row.is_eaten),
    is_outside: Boolean(row.is_outside),
    food_id: typeof row.food_id === 'string' ? row.food_id : null,
    recipe_id: typeof row.recipe_id === 'string' ? row.recipe_id : null,
    grams_equiv:
      row.grams_equiv !== null && row.grams_equiv !== undefined
        ? Number(row.grams_equiv)
        : null,
    auto_oil_tsp:
      row.auto_oil_tsp !== null && row.auto_oil_tsp !== undefined
        ? Number(row.auto_oil_tsp)
        : null,
    nutrients: normalizeNutrients(row.nutrients as Record<string, number> | undefined),
  }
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

const GLOBAL_FOODS_CACHE_KEY = 'platelog_global_foods_v1'
const GLOBAL_FOODS_CACHE_TTL_MS = 12 * 60 * 60 * 1000 // 12 hours

interface CachedGlobalFoodsPayload {
  v: 1
  savedAt: number
  foods: DietFood[]
}

/** Reads cached global starter foods from localStorage for ~0ms initial Food Picker paint. */
export function readGlobalFoodsCache(): { foods: DietFood[]; isFresh: boolean } {
  if (typeof window === 'undefined') return { foods: [], isFresh: false }
  try {
    const raw = window.localStorage.getItem(GLOBAL_FOODS_CACHE_KEY)
    if (!raw) return { foods: [], isFresh: false }
    const parsed = JSON.parse(raw) as Partial<CachedGlobalFoodsPayload>
    if (parsed.v !== 1 || !Array.isArray(parsed.foods) || typeof parsed.savedAt !== 'number') {
      return { foods: [], isFresh: false }
    }
    const normalized = parsed.foods.map((row) =>
      normalizeFoodRow(row as unknown as Record<string, unknown>),
    )
    const isFresh = Date.now() - parsed.savedAt < GLOBAL_FOODS_CACHE_TTL_MS
    return { foods: normalized, isFresh }
  } catch {
    return { foods: [], isFresh: false }
  }
}

function writeGlobalFoodsCache(globalFoods: DietFood[]): void {
  if (typeof window === 'undefined') return
  try {
    const payload: CachedGlobalFoodsPayload = {
      v: 1,
      savedAt: Date.now(),
      foods: globalFoods,
    }
    window.localStorage.setItem(GLOBAL_FOODS_CACHE_KEY, JSON.stringify(payload))
  } catch {
    // Non-fatal storage quota error
  }
}

export async function fetchFoods(
  userId: string,
  options?: { forceRefreshGlobal?: boolean },
): Promise<DietFood[]> {
  const client = requireClient()
  const cached = readGlobalFoodsCache()

  if (!options?.forceRefreshGlobal && cached.isFresh && cached.foods.length > 0) {
    // Fast path: fetch only personal foods while reusing fresh 12h global starter cache
    const { data, error } = await client
      .from('diet_foods')
      .select('*')
      .eq('user_id', userId)
      .order('name', { ascending: true })

    if (error) throw error
    const personal = (data ?? []).map((row) =>
      normalizeFoodRow(row as Record<string, unknown>),
    )
    return [...personal, ...cached.foods].sort((a, b) => a.name.localeCompare(b.name))
  }

  const { data, error } = await client
    .from('diet_foods')
    .select('*')
    .or(`user_id.is.null,user_id.eq.${userId}`)
    .order('name', { ascending: true })

  if (error) {
    if (cached.foods.length > 0) return cached.foods
    throw error
  }
  const all = (data ?? []).map((row) => normalizeFoodRow(row as Record<string, unknown>))
  const globalOnly = all.filter((f) => f.user_id === null)
  if (globalOnly.length > 0) {
    writeGlobalFoodsCache(globalOnly)
  }
  return all
}

export async function upsertUserFood(params: {
  id?: string
  userId: string
  name: string
  hinglishAliases?: string[]
  category?: string
  defaultState?: FoodState
  per100g: NutrientValues
  units: FoodUnit[]
  source?: string
}): Promise<DietFood> {
  const client = requireClient()
  const { data, error } = await client
    .from('diet_foods')
    .upsert(
      {
        id: params.id ?? generateId(),
        user_id: params.userId,
        name: params.name.trim(),
        hinglish_aliases: (params.hinglishAliases ?? []).map((a) => a.toLowerCase().trim()).filter(Boolean),
        category: params.category ?? 'custom',
        default_state: params.defaultState ?? 'ready',
        per_100g: params.per100g,
        units: params.units,
        source: params.source ?? 'custom',
      },
      { onConflict: 'id' },
    )
    .select('*')
    .single()

  if (error) throw error
  return normalizeFoodRow(data as Record<string, unknown>)
}

export async function deleteUserFood(userId: string, foodId: string): Promise<void> {
  const client = requireClient()
  const { error } = await client
    .from('diet_foods')
    .delete()
    .eq('id', foodId)
    .eq('user_id', userId)

  if (error) throw error
}

export async function fetchRecipes(userId: string): Promise<DietRecipe[]> {
  const client = requireClient()
  const { data, error } = await client
    .from('diet_recipes')
    .select('*')
    .eq('user_id', userId)
    .order('title', { ascending: true })

  if (error) throw error
  return (data ?? []).map((row) => normalizeRecipeRow(row as Record<string, unknown>))
}

export async function upsertRecipe(params: {
  id?: string
  userId: string
  title: string
  ingredients: RecipeIngredient[]
  servings: number
  unitLabel: string
  computedTotals: NutrientValues
}): Promise<DietRecipe> {
  const client = requireClient()
  const { data, error } = await client
    .from('diet_recipes')
    .upsert(
      {
        id: params.id ?? generateId(),
        user_id: params.userId,
        title: params.title.trim(),
        ingredients: params.ingredients,
        servings: Math.max(0.25, params.servings),
        unit_label: params.unitLabel.trim() || 'serving',
        computed_totals: params.computedTotals,
      },
      { onConflict: 'id' },
    )
    .select('*')
    .single()

  if (error) throw error
  return normalizeRecipeRow(data as Record<string, unknown>)
}

export async function deleteRecipe(userId: string, recipeId: string): Promise<void> {
  const client = requireClient()
  const { error } = await client
    .from('diet_recipes')
    .delete()
    .eq('id', recipeId)
    .eq('user_id', userId)

  if (error) throw error
}

/** Lightweight capped query for recent entry frequency used in Layer 1 search ranking. */
export async function fetchRecentEntryFrequency(
  userId: string,
): Promise<Record<string, number>> {
  const client = requireClient()
  const { data, error } = await client
    .from('diet_entries')
    .select('title')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(120)

  if (error) throw error
  const freq: Record<string, number> = {}
  for (const row of data ?? []) {
    const key = typeof row.title === 'string' ? row.title.toLowerCase().trim() : ''
    if (key) freq[key] = (freq[key] ?? 0) + 1
  }
  return freq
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
  return (data ?? []).map((row) => normalizeEntryRow(row as Record<string, unknown>))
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

export interface InsertEntryInput {
  id: string
  user_id: string
  log_date: string
  meal_slot: MealSlot
  food_id?: string | null
  recipe_id?: string | null
  title: string
  quantity: number
  unit: string
  grams_equiv?: number | null
  is_eaten: boolean
  is_outside: boolean
  auto_oil_tsp?: number | null
  source_tag: string
  nutrients: Record<string, number>
  sort_order: number
}

export async function insertEntries(
  entries: InsertEntryInput[],
): Promise<DietEntry[]> {
  if (entries.length === 0) return []
  const client = requireClient()
  const { data, error } = await client
    .from('diet_entries')
    .upsert(entries, { onConflict: 'id', ignoreDuplicates: true })
    .select('*')

  if (error) throw error
  return (data ?? []).map((row) => normalizeEntryRow(row as Record<string, unknown>))
}

export async function updateEntryById(
  userId: string,
  entryId: string,
  patch: Partial<{
    meal_slot: MealSlot
    food_id: string | null
    recipe_id: string | null
    title: string
    quantity: number
    unit: string
    grams_equiv: number | null
    is_eaten: boolean
    is_outside: boolean
    auto_oil_tsp: number | null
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
  return normalizeEntryRow(data as Record<string, unknown>)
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

// ============================================================================
// Phase 4: Paginated Analytics, History Search, Full Export & Protected Reset
// ============================================================================

const PAGE_SIZE = 1000

/** Fetches ALL entries in [startDate, endDate] with pagination (never truncates at 1000). */
export async function fetchEntriesInRange(
  userId: string,
  startDate: string,
  endDate: string,
): Promise<DietEntry[]> {
  const client = requireClient()
  const all: DietEntry[] = []
  let from = 0

  while (true) {
    const { data, error } = await client
      .from('diet_entries')
      .select('*')
      .eq('user_id', userId)
      .gte('log_date', startDate)
      .lte('log_date', endDate)
      .order('log_date', { ascending: true })
      .order('sort_order', { ascending: true })
      .range(from, from + PAGE_SIZE - 1)

    if (error) throw error
    const rows = data ?? []
    for (const row of rows) {
      all.push(normalizeEntryRow(row as Record<string, unknown>))
    }
    if (rows.length < PAGE_SIZE) break
    from += PAGE_SIZE
  }

  return all
}

/** Fetches ALL daily logs in [startDate, endDate] with pagination. */
export async function fetchDailyLogsInRange(
  userId: string,
  startDate: string,
  endDate: string,
): Promise<DietDailyLog[]> {
  const client = requireClient()
  const all: DietDailyLog[] = []
  let from = 0

  while (true) {
    const { data, error } = await client
      .from('diet_daily_logs')
      .select('*')
      .eq('user_id', userId)
      .gte('log_date', startDate)
      .lte('log_date', endDate)
      .order('log_date', { ascending: true })
      .range(from, from + PAGE_SIZE - 1)

    if (error) throw error
    const rows = data ?? []
    for (const row of rows) {
      all.push({
        ...(row as DietDailyLog),
        day_type: row.day_type === 'rest' ? 'rest' : 'workout',
        water_ml: safeNum(row.water_ml),
        bodyweight_kg:
          row.bodyweight_kg !== null && row.bodyweight_kg !== undefined
            ? Number(row.bodyweight_kg)
            : null,
        supplements_done:
          row.supplements_done && typeof row.supplements_done === 'object'
            ? (row.supplements_done as Record<string, boolean>)
            : {},
        daily_note: typeof row.daily_note === 'string' ? row.daily_note : null,
      })
    }
    if (rows.length < PAGE_SIZE) break
    from += PAGE_SIZE
  }

  return all
}

/** Fetches recent weigh-ins strictly before `beforeDate` so EMA starts cleanly on 7D/30D views. */
export async function fetchEarlierWeighIns(
  userId: string,
  beforeDate: string,
  limit = 60,
): Promise<Array<{ date: string; kg: number }>> {
  const client = requireClient()
  const { data, error } = await client
    .from('diet_daily_logs')
    .select('log_date, bodyweight_kg')
    .eq('user_id', userId)
    .lt('log_date', beforeDate)
    .not('bodyweight_kg', 'is', null)
    .order('log_date', { ascending: false })
    .limit(limit)

  if (error) throw error
  return (data ?? [])
    .filter((row) => row.bodyweight_kg !== null && Number.isFinite(Number(row.bodyweight_kg)))
    .map((row) => ({
      date: String(row.log_date),
      kg: Number(row.bodyweight_kg),
    }))
    .reverse()
}

export interface HistorySearchHit {
  id: string
  log_date: string
  kind: 'entry' | 'note'
  title: string
  subtitle: string
  calories?: number
}

/** Searches past entries and daily notes in paginated batches of 30. */
export async function searchHistory(params: {
  userId: string
  query: string
  offset: number
  limit?: number
}): Promise<{ hits: HistorySearchHit[]; hasMore: boolean }> {
  const client = requireClient()
  const limit = params.limit ?? 30
  const trimmed = params.query.trim().replace(/[,%]/g, '')
  if (!trimmed) return { hits: [], hasMore: false }

  const pattern = `%${trimmed}%`

  const [entryRes, noteRes] = await Promise.all([
    client
      .from('diet_entries')
      .select('id, log_date, meal_slot, title, quantity, unit, is_eaten, source_tag, nutrients')
      .eq('user_id', params.userId)
      .or(`title.ilike.${pattern},meal_slot.ilike.${pattern},source_tag.ilike.${pattern}`)
      .order('log_date', { ascending: false })
      .range(params.offset, params.offset + limit - 1),
    client
      .from('diet_daily_logs')
      .select('id, log_date, day_type, daily_note')
      .eq('user_id', params.userId)
      .ilike('daily_note', pattern)
      .order('log_date', { ascending: false })
      .range(params.offset, params.offset + limit - 1),
  ])

  if (entryRes.error) throw entryRes.error
  if (noteRes.error) throw noteRes.error

  const hits: HistorySearchHit[] = []
  for (const row of entryRes.data ?? []) {
    const n = normalizeNutrients(row.nutrients as Record<string, number> | undefined)
    hits.push({
      id: `e:${row.id}`,
      log_date: String(row.log_date),
      kind: 'entry',
      title: String(row.title),
      subtitle: `${row.meal_slot} · ${row.quantity} ${row.unit}${row.is_eaten ? '' : ' · Planned'}`,
      calories: n.calories,
    })
  }
  for (const row of noteRes.data ?? []) {
    hits.push({
      id: `n:${row.id}`,
      log_date: String(row.log_date),
      kind: 'note',
      title: String(row.daily_note ?? ''),
      subtitle: `Daily note · ${row.day_type}`,
    })
  }

  hits.sort((a, b) => b.log_date.localeCompare(a.log_date))
  const hasMore =
    (entryRes.data?.length ?? 0) === limit || (noteRes.data?.length ?? 0) === limit

  return { hits, hasMore }
}

/** Fetches ALL user entries across all dates with pagination (for CSV/JSON exports). */
export async function fetchAllUserEntriesPaginated(
  userId: string,
): Promise<DietEntry[]> {
  const client = requireClient()
  const all: DietEntry[] = []
  let from = 0

  while (true) {
    const { data, error } = await client
      .from('diet_entries')
      .select('*')
      .eq('user_id', userId)
      .order('log_date', { ascending: true })
      .order('sort_order', { ascending: true })
      .range(from, from + PAGE_SIZE - 1)

    if (error) throw error
    const rows = data ?? []
    for (const row of rows) {
      all.push(normalizeEntryRow(row as Record<string, unknown>))
    }
    if (rows.length < PAGE_SIZE) break
    from += PAGE_SIZE
  }

  return all
}

/** Fetches ALL user daily logs across all dates with pagination (for CSV/JSON exports). */
export async function fetchAllUserDailyLogsPaginated(
  userId: string,
): Promise<DietDailyLog[]> {
  const client = requireClient()
  const all: DietDailyLog[] = []
  let from = 0

  while (true) {
    const { data, error } = await client
      .from('diet_daily_logs')
      .select('*')
      .eq('user_id', userId)
      .order('log_date', { ascending: true })
      .range(from, from + PAGE_SIZE - 1)

    if (error) throw error
    const rows = data ?? []
    for (const row of rows) {
      all.push({
        ...(row as DietDailyLog),
        day_type: row.day_type === 'rest' ? 'rest' : 'workout',
        water_ml: safeNum(row.water_ml),
        bodyweight_kg:
          row.bodyweight_kg !== null && row.bodyweight_kg !== undefined
            ? Number(row.bodyweight_kg)
            : null,
        supplements_done:
          row.supplements_done && typeof row.supplements_done === 'object'
            ? (row.supplements_done as Record<string, boolean>)
            : {},
        daily_note: typeof row.daily_note === 'string' ? row.daily_note : null,
      })
    }
    if (rows.length < PAGE_SIZE) break
    from += PAGE_SIZE
  }

  return all
}

export async function fetchAllUserScanMemory(
  userId: string,
): Promise<DietScanMemory[]> {
  const client = requireClient()
  const { data, error } = await client
    .from('diet_scan_memory')
    .select('*')
    .eq('user_id', userId)

  if (error) throw error
  return (data ?? []) as DietScanMemory[]
}

/**
 * Erases ONLY the current user's personal PlateLog data.
 * NEVER touches global diet_foods (user_id IS NULL), diet_allowed_users, or non-diet_ tables.
 */
export async function resetUserAccountData(
  userId: string,
  includeProfile: boolean,
): Promise<void> {
  const client = requireClient()
  const tables = [
    'diet_entries',
    'diet_daily_logs',
    'diet_default_plans',
    'diet_recipes',
    'diet_foods',
    'diet_scan_memory',
  ] as const

  for (const table of tables) {
    const { error } = await client.from(table).delete().eq('user_id', userId)
    if (error) throw error
  }

  if (includeProfile) {
    const { error } = await client
      .from('diet_profiles')
      .delete()
      .eq('user_id', userId)
    if (error) throw error
  }
}

// ============================================================================
// Phase 5: Smart Photo Scan Quota Read & Self-Learning Memory Helpers
// ============================================================================

export async function fetchTodayScanUsage(
  userId: string,
  scanDate: string,
): Promise<number> {
  const client = requireClient()
  const { data, error } = await client
    .from('diet_scan_usage')
    .select('count')
    .eq('user_id', userId)
    .eq('scan_date', scanDate)
    .maybeSingle()

  if (error) throw error
  return safeNum(data?.count)
}

export async function upsertScanMemory(params: {
  userId: string
  patternKey: string
  correction: Record<string, unknown>
}): Promise<DietScanMemory> {
  const client = requireClient()
  const { data, error } = await client
    .from('diet_scan_memory')
    .upsert(
      {
        id: generateId(),
        user_id: params.userId,
        pattern_key: params.patternKey,
        correction: params.correction,
      },
      { onConflict: 'user_id,pattern_key' },
    )
    .select('*')
    .single()

  if (error) throw error
  return data as DietScanMemory
}

export async function deleteScanMemoryById(
  userId: string,
  memoryId: string,
): Promise<void> {
  const client = requireClient()
  const { error } = await client
    .from('diet_scan_memory')
    .delete()
    .eq('id', memoryId)
    .eq('user_id', userId)

  if (error) throw error
}
