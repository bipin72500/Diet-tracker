import {
  AlertCircle,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Droplets,
  Dumbbell,
  Leaf,
  Loader2,
  NotebookPen,
  RefreshCw,
  Scale,
  SlidersHorizontal,
} from 'lucide-react'
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react'
import { CalorieRing } from '../../components/CalorieRing'
import { DayStrip } from '../../components/DayStrip'
import type { ToastState } from '../../components/UndoToast'
import {
  deleteEntryById,
  extractSupplements,
  fetchActivityDotsForRange,
  fetchDailyLog,
  fetchEntriesForDate,
  insertEntries,
  updateEntryById,
  upsertDailyLog,
  upsertDefaultPlanSlot,
} from '../../lib/data'
import {
  formatFriendlyDate,
  getLastNDaysKeys,
  getLocalDateKey,
  shiftDateKey,
} from '../../lib/date'
import {
  generateId,
  gentleHaptic,
  getActiveMealSlotForHour,
  MEAL_SLOTS,
  normalizeMealSlot,
} from '../../lib/meals'
import {
  computeBalance,
  formatGrams,
  formatKcal,
  normalizeNutrients,
  safeNum,
  sumEatenEntries,
} from '../../lib/nutrition'
import { extractCustomMeasures } from '../../lib/foodUnits'
import type {
  DayType,
  DefaultPlanItem,
  DietDefaultPlan,
  DietEntry,
  DietFood,
  DietProfile,
  DietRecipe,
  MacroTargets,
  MealSlot,
} from '../../types/database'
import { FoodPickerSheet, type FoodPickResult } from '../foods/FoodPickerSheet'
import { EditEntrySheet, type EditEntryPatch } from '../today/EditEntrySheet'
import { MealSlotCard } from '../today/MealSlotCard'
import { TodaySkeleton } from '../today/TodaySkeleton'

export interface TodayTabHandle {
  openAddSheet: (slot?: MealSlot) => void
  copyYesterdayAll: () => void
  flushPendingSave: () => Promise<void>
  reloadCurrentDate: () => void
}

interface TodayTabProps {
  userId: string
  selectedDate: string
  onSelectDate: (dateKey: string) => void
  profile: DietProfile | null
  defaultPlans: DietDefaultPlan[]
  plansLoaded: boolean
  foods: DietFood[]
  recipes: DietRecipe[]
  recentFreq: Record<string, number>
  onFoodCached: (food: DietFood) => void
  onEntryLoggedTitle: (title: string) => void
  onOpenCustomFood: (initialName: string) => void
  onOpenRecipeBuilder: () => void
  onRecipeSaved?: (recipe: DietRecipe) => void
  onOpenScan?: () => void
  onPlanUpdated: (updated: DietDefaultPlan) => void
  onOpenProfileEditor: () => void
  onShowToast: (toast: ToastState) => void
}

type SaveStatus = 'idle' | 'saving' | 'saved' | 'error'

interface PendingLogSnapshot {
  logDate: string
  logId: string
  dayType: DayType
  waterMl: number
  bodyweightKg: number | null
  supplementsDone: Record<string, boolean>
  dailyNote: string | null
}

const DEFAULT_TARGETS: MacroTargets = {
  calories: 2000,
  protein_g: 130,
  carbs_g: 220,
  fat_g: 65,
  fiber_g: 30,
  water_ml: 3000,
}

const AUTOSAVE_DEBOUNCE_MS = 650

export const TodayTab = forwardRef<TodayTabHandle, TodayTabProps>(function TodayTab(
  {
    userId,
    selectedDate,
    onSelectDate,
    profile,
    defaultPlans,
    plansLoaded,
    foods,
    recipes,
    recentFreq,
    onFoodCached,
    onEntryLoggedTitle,
    onOpenCustomFood,
    onOpenRecipeBuilder,
    onRecipeSaved,
    onOpenScan,
    onPlanUpdated,
    onOpenProfileEditor,
    onShowToast,
  },
  ref,
) {
  const todayKey = getLocalDateKey()
  const supplements = useMemo(() => extractSupplements(profile), [profile])
  const customMeasures = useMemo(() => extractCustomMeasures(profile), [profile])

  // Active day state
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [entries, setEntries] = useState<DietEntry[]>([])
  const [yesterdayCounts, setYesterdayCounts] = useState<Record<MealSlot, number>>({
    breakfast: 0,
    lunch: 0,
    snack: 0,
    dinner: 0,
    other: 0,
  })
  const [dayType, setDayType] = useState<DayType>('workout')
  const [waterMl, setWaterMl] = useState(0)
  const [bodyweightInput, setBodyweightInput] = useState('')
  const [supplementsDone, setSupplementsDone] = useState<Record<string, boolean>>({})
  const [dailyNote, setDailyNote] = useState('')
  const [noteOpen, setNoteOpen] = useState(false)
  const [activityDots, setActivityDots] = useState<Record<string, boolean>>({})
  const [reloadTick, setReloadTick] = useState(0)
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle')
  const [copyingYesterday, setCopyingYesterday] = useState(false)
  const [showConsumedMacros, setShowConsumedMacros] = useState(false)

  // Meal slot accordion state (time-aware default)
  const [expandedOverrides, setExpandedOverrides] = useState<Record<string, boolean>>(
    {},
  )

  // Sheets
  const [addSheetSlot, setAddSheetSlot] = useState<MealSlot | null>(null)
  const [editingEntry, setEditingEntry] = useState<DietEntry | null>(null)

  // Refs for race-free auto-save, date-switching, and hydration guards
  const activeDateRef = useRef<string>(selectedDate)
  const currentLogIdRef = useRef<string>(generateId())
  const loadSeqRef = useRef<number>(0)
  const debounceTimerRef = useRef<number | null>(null)
  const pendingSnapshotRef = useRef<PendingLogSnapshot | null>(null)
  const hydratedDatesRef = useRef<Set<string>>(new Set())
  const hydratingDateRef = useRef<string | null>(null)
  const togglingEntryIdsRef = useRef<Set<string>>(new Set())
  const defaultPlansRef = useRef<DietDefaultPlan[]>(defaultPlans)

  useEffect(() => {
    defaultPlansRef.current = defaultPlans
  }, [defaultPlans])

  // Execute a log upsert strictly tagged to the snapshot's own logDate
  const executeLogSave = useCallback(
    async (snapshot: PendingLogSnapshot) => {
      setSaveStatus('saving')
      try {
        const saved = await upsertDailyLog({
          id: snapshot.logId,
          userId,
          logDate: snapshot.logDate,
          dayType: snapshot.dayType,
          waterMl: snapshot.waterMl,
          bodyweightKg: snapshot.bodyweightKg,
          supplementsDone: snapshot.supplementsDone,
          dailyNote: snapshot.dailyNote,
        })
        if (activeDateRef.current === snapshot.logDate) {
          currentLogIdRef.current = saved.id
          setSaveStatus('saved')
        }
        // Only clear pending ref if it still matches this snapshot
        if (pendingSnapshotRef.current === snapshot) {
          pendingSnapshotRef.current = null
        }
      } catch {
        if (pendingSnapshotRef.current === null) {
          pendingSnapshotRef.current = snapshot
        }
        if (activeDateRef.current === snapshot.logDate) {
          setSaveStatus('error')
        }
      }
    },
    [userId],
  )

  const flushPendingSave = useCallback(async () => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current)
      debounceTimerRef.current = null
    }
    const snapshot = pendingSnapshotRef.current
    if (!snapshot) return
    pendingSnapshotRef.current = null
    await executeLogSave(snapshot)
  }, [executeLogSave])

  const scheduleLogSave = useCallback(
    (nextSnapshot: PendingLogSnapshot, immediate = false) => {
      pendingSnapshotRef.current = nextSnapshot
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current)
        debounceTimerRef.current = null
      }
      if (immediate) {
        void executeLogSave(nextSnapshot)
        return
      }
      setSaveStatus('saving')
      debounceTimerRef.current = window.setTimeout(() => {
        debounceTimerRef.current = null
        const latest = pendingSnapshotRef.current
        if (latest) {
          void executeLogSave(latest)
        }
      }, AUTOSAVE_DEBOUNCE_MS)
    },
    [executeLogSave],
  )

  const buildSnapshot = useCallback(
    (overrides?: Partial<PendingLogSnapshot>): PendingLogSnapshot => {
      const parsedBw = bodyweightInput.trim() === '' ? null : Number(bodyweightInput)
      const validBw =
        parsedBw !== null && Number.isFinite(parsedBw) && parsedBw >= 25 && parsedBw <= 250
          ? Number(parsedBw.toFixed(1))
          : null
      const trimmedNote = dailyNote.trim()
      return {
        logDate: activeDateRef.current,
        logId: currentLogIdRef.current,
        dayType,
        waterMl,
        bodyweightKg: validBw,
        supplementsDone,
        dailyNote: trimmedNote.length > 0 ? trimmedNote : null,
        ...overrides,
      }
    },
    [bodyweightInput, dailyNote, dayType, supplementsDone, waterMl],
  )

  // Fetch 7-day activity dots for the DayStrip range
  useEffect(() => {
    let active = true
    const keys = getLastNDaysKeys(7, getLocalDateKey())
    if (keys.length === 0) return
    fetchActivityDotsForRange(userId, keys[0], keys[keys.length - 1])
      .then((dots) => {
        if (active) setActivityDots(dots)
      })
      .catch(() => {
        // Non-fatal UI enhancement
      })
    return () => {
      active = false
    }
  }, [userId])

  // Load selected day with strict date-switch flush guard and auto-hydration
  useEffect(() => {
    if (!plansLoaded) return
    let cancelled = false
    const targetDate = selectedDate
    const seq = ++loadSeqRef.current
    activeDateRef.current = targetDate

    const run = async () => {
      // Flush any unsaved edits strictly to the previous date first
      if (
        pendingSnapshotRef.current &&
        pendingSnapshotRef.current.logDate !== targetDate
      ) {
        await flushPendingSave()
      }

      if (cancelled || seq !== loadSeqRef.current) return
      setLoading(true)
      setLoadError(null)
      setExpandedOverrides({})

      try {
        const yesterdayKey = shiftDateKey(targetDate, -1)
        const [logRow, entryRows, yestRows] = await Promise.all([
          fetchDailyLog(userId, targetDate),
          fetchEntriesForDate(userId, targetDate),
          fetchEntriesForDate(userId, yesterdayKey).catch(() => [] as DietEntry[]),
        ])

        if (cancelled || seq !== loadSeqRef.current || activeDateRef.current !== targetDate) {
          return
        }

        const counts: Record<MealSlot, number> = {
          breakfast: 0,
          lunch: 0,
          snack: 0,
          dinner: 0,
          other: 0,
        }
        for (const r of yestRows) {
          counts[normalizeMealSlot(r.meal_slot)] += 1
        }
        setYesterdayCounts(counts)

        const resolvedDayType: DayType = logRow?.day_type === 'rest' ? 'rest' : 'workout'
        currentLogIdRef.current = logRow?.id ?? generateId()
        setDayType(resolvedDayType)
        setWaterMl(logRow?.water_ml ?? 0)
        setBodyweightInput(
          logRow?.bodyweight_kg !== null && logRow?.bodyweight_kg !== undefined
            ? String(logRow.bodyweight_kg)
            : '',
        )
        setSupplementsDone(logRow?.supplements_done ?? {})
        setDailyNote(logRow?.daily_note ?? '')
        setNoteOpen(Boolean(logRow?.daily_note))
        setSaveStatus(logRow ? 'saved' : 'idle')

        // Auto-hydrate ONLY for untouched empty days with zero existing entries and zero existing daily log
        const shouldAutoHydrate =
          entryRows.length === 0 &&
          !logRow &&
          !hydratedDatesRef.current.has(targetDate) &&
          hydratingDateRef.current !== targetDate

        if (shouldAutoHydrate) {
          const planRowsForType = defaultPlansRef.current.filter(
            (p) => p.plan_type === resolvedDayType && p.items.length > 0,
          )
          if (planRowsForType.length > 0) {
            hydratingDateRef.current = targetDate
            hydratedDatesRef.current.add(targetDate)
            const toInsert = planRowsForType.flatMap((planRow) =>
              planRow.items.map((item, idx) => ({
                id: generateId(),
                user_id: userId,
                log_date: targetDate,
                meal_slot: normalizeMealSlot(planRow.meal_slot),
                food_id: item.food_id ?? null,
                recipe_id: item.recipe_id ?? null,
                title: item.title,
                quantity: item.quantity > 0 ? item.quantity : 1,
                unit: item.unit || 'serving',
                grams_equiv: item.grams_equiv ?? null,
                is_eaten: false,
                is_outside: Boolean(item.is_outside),
                auto_oil_tsp: item.auto_oil_tsp ?? null,
                source_tag: item.source_tag || 'default_plan',
                nutrients: { ...normalizeNutrients(item.nutrients) },
                sort_order: idx,
              })),
            )
            try {
              const inserted = await insertEntries(toInsert)
              if (
                !cancelled &&
                seq === loadSeqRef.current &&
                activeDateRef.current === targetDate
              ) {
                setEntries(inserted)
              }
            } finally {
              if (hydratingDateRef.current === targetDate) {
                hydratingDateRef.current = null
              }
            }
          } else {
            hydratedDatesRef.current.add(targetDate)
            setEntries([])
          }
        } else {
          hydratedDatesRef.current.add(targetDate)
          setEntries(entryRows)
        }
      } catch (err) {
        if (!cancelled && seq === loadSeqRef.current) {
          setLoadError(
            err instanceof Error
              ? err.message
              : 'Could not load this day. Check your connection.',
          )
        }
      } finally {
        if (!cancelled && seq === loadSeqRef.current) {
          setLoading(false)
        }
      }
    }

    const raf = window.requestAnimationFrame(() => {
      void run()
    })

    return () => {
      cancelled = true
      window.cancelAnimationFrame(raf)
    }
  }, [flushPendingSave, plansLoaded, reloadTick, selectedDate, userId])

  // Flush on unmount so tab switches never drop edits
  useEffect(() => {
    return () => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current)
        debounceTimerRef.current = null
      }
      const pending = pendingSnapshotRef.current
      if (pending) {
        pendingSnapshotRef.current = null
        void upsertDailyLog({
          id: pending.logId,
          userId,
          logDate: pending.logDate,
          dayType: pending.dayType,
          waterMl: pending.waterMl,
          bodyweightKg: pending.bodyweightKg,
          supplementsDone: pending.supplementsDone,
          dailyNote: pending.dailyNote,
        }).catch(() => {
          // Non-fatal unmount flush
        })
      }
    }
  }, [userId])

  // Derive live DayStrip dot for the currently selected date
  const effectiveActivityDots = useMemo(() => {
    const hasEaten = entries.some((e) => e.is_eaten)
    if (Boolean(activityDots[selectedDate]) === hasEaten) return activityDots
    return { ...activityDots, [selectedDate]: hasEaten }
  }, [activityDots, entries, selectedDate])

  // Active targets based on Workout / Rest toggle
  const activeTargets: MacroTargets = useMemo(() => {
    const selected =
      dayType === 'rest' ? profile?.rest_targets : profile?.workout_targets
    return selected
      ? {
          calories: safeNum(selected.calories) || DEFAULT_TARGETS.calories,
          protein_g: safeNum(selected.protein_g) || DEFAULT_TARGETS.protein_g,
          carbs_g: safeNum(selected.carbs_g) || DEFAULT_TARGETS.carbs_g,
          fat_g: safeNum(selected.fat_g) || DEFAULT_TARGETS.fat_g,
          fiber_g: safeNum(selected.fiber_g) || DEFAULT_TARGETS.fiber_g,
          water_ml: safeNum(selected.water_ml) || DEFAULT_TARGETS.water_ml,
        }
      : DEFAULT_TARGETS
  }, [dayType, profile])

  // Consumed strictly from is_eaten === true
  const consumed = useMemo(() => sumEatenEntries(entries), [entries])

  // Group entries by canonical meal slot
  const groupedEntries = useMemo(() => {
    const map: Record<MealSlot, DietEntry[]> = {
      breakfast: [],
      lunch: [],
      snack: [],
      dinner: [],
      other: [],
    }
    for (const entry of entries) {
      map[normalizeMealSlot(entry.meal_slot)].push(entry)
    }
    return map
  }, [entries])

  const activeHourSlot = getActiveMealSlotForHour()

  const isSlotExpanded = (slot: MealSlot): boolean => {
    if (slot in expandedOverrides) return expandedOverrides[slot]
    const slotItems = groupedEntries[slot]
    const allEaten = slotItems.length > 0 && slotItems.every((i) => i.is_eaten)
    if (slot === activeHourSlot && !allEaten) return true
    if (allEaten) return false
    return slotItems.length > 0
  }

  // Date switch helper guaranteeing flush before changing date
  const switchDate = useCallback(
    async (nextDate: string) => {
      if (!nextDate || nextDate === selectedDate) return
      await flushPendingSave()
      onSelectDate(nextDate)
    },
    [flushPendingSave, onSelectDate, selectedDate],
  )

  // Daily log mutation handlers
  const handleToggleDayType = (next: DayType) => {
    if (next === dayType) return
    setDayType(next)
    scheduleLogSave(buildSnapshot({ dayType: next }), true)
  }

  const handleAdjustWater = (deltaMl: number) => {
    const next = Math.max(0, Math.min(8000, waterMl + deltaMl))
    setWaterMl(next)
    scheduleLogSave(buildSnapshot({ waterMl: next }))
  }

  const handleBodyweightChange = (raw: string) => {
    setBodyweightInput(raw)
    const parsed = raw.trim() === '' ? null : Number(raw)
    const valid =
      parsed !== null && Number.isFinite(parsed) && parsed >= 25 && parsed <= 250
        ? Number(parsed.toFixed(1))
        : null
    scheduleLogSave(buildSnapshot({ bodyweightKg: valid }))
  }

  const handleToggleSupplement = (suppId: string) => {
    gentleHaptic(10)
    const next = { ...supplementsDone, [suppId]: !supplementsDone[suppId] }
    setSupplementsDone(next)
    scheduleLogSave(buildSnapshot({ supplementsDone: next }), true)
  }

  const handleDailyNoteChange = (raw: string) => {
    setDailyNote(raw)
    const trimmed = raw.trim()
    scheduleLogSave(buildSnapshot({ dailyNote: trimmed.length > 0 ? trimmed : null }))
  }

  // Entry CRUD handlers
  const handleAddEntry = async (payload: FoodPickResult) => {
    const targetDate = activeDateRef.current
    const slotCount = groupedEntries[payload.mealSlot].length
    const [inserted] = await insertEntries([
      {
        id: generateId(),
        user_id: userId,
        log_date: targetDate,
        meal_slot: payload.mealSlot,
        food_id: payload.foodId,
        recipe_id: payload.recipeId,
        title: payload.title,
        quantity: payload.quantity,
        unit: payload.unit,
        grams_equiv: payload.gramsEquiv,
        is_eaten: payload.isEaten,
        is_outside: payload.isOutside,
        auto_oil_tsp: payload.autoOilTsp,
        source_tag: payload.sourceTag,
        nutrients: { ...payload.nutrients },
        sort_order: slotCount,
      },
    ])
    if (inserted && activeDateRef.current === targetDate) {
      setEntries((prev) => [...prev, inserted])
      setExpandedOverrides((prev) => ({ ...prev, [payload.mealSlot]: true }))
      onEntryLoggedTitle(payload.title)
      setSaveStatus('saved')
    }
  }

  const handleToggleEaten = async (entry: DietEntry) => {
    if (togglingEntryIdsRef.current.has(entry.id)) return
    togglingEntryIdsRef.current.add(entry.id)

    const nextEaten = !entry.is_eaten
    setEntries((prev) =>
      prev.map((item) =>
        item.id === entry.id ? { ...item, is_eaten: nextEaten } : item,
      ),
    )
    setSaveStatus('saving')
    try {
      await updateEntryById(userId, entry.id, { is_eaten: nextEaten })
      setSaveStatus('saved')
    } catch {
      // Revert optimistic update on failure
      setEntries((prev) =>
        prev.map((item) =>
          item.id === entry.id ? { ...item, is_eaten: entry.is_eaten } : item,
        ),
      )
      setSaveStatus('error')
      onShowToast({
        id: generateId(),
        message: 'Could not update item. Check connection.',
      })
    } finally {
      togglingEntryIdsRef.current.delete(entry.id)
    }
  }

  const handleSaveEditedEntry = async (
    entryId: string,
    patch: EditEntryPatch,
  ) => {
    setSaveStatus('saving')
    const updated = await updateEntryById(userId, entryId, {
      ...patch,
      nutrients: { ...patch.nutrients },
    })
    setEntries((prev) =>
      prev.map((item) => (item.id === entryId ? updated : item)),
    )
    setSaveStatus('saved')
  }

  const handleDeleteEntry = (entry: DietEntry) => {
    const targetDate = activeDateRef.current
    // Optimistically remove immediately and mark date touched so it never auto-refills
    hydratedDatesRef.current.add(targetDate)
    setEntries((prev) => prev.filter((item) => item.id !== entry.id))
    setSaveStatus('saving')

    void deleteEntryById(userId, entry.id)
      .then(() => {
        setSaveStatus('saved')
      })
      .catch(() => {
        if (activeDateRef.current === targetDate) {
          setEntries((prev) => [...prev, entry])
          setSaveStatus('error')
        }
      })

    onShowToast({
      id: generateId(),
      message: `Removed "${entry.title}"`,
      actionLabel: 'Undo',
      onAction: () => {
        void insertEntries([
          {
            id: entry.id,
            user_id: userId,
            log_date: entry.log_date,
            meal_slot: normalizeMealSlot(entry.meal_slot),
            food_id: entry.food_id,
            recipe_id: entry.recipe_id,
            title: entry.title,
            quantity: entry.quantity,
            unit: entry.unit,
            grams_equiv: entry.grams_equiv,
            is_eaten: entry.is_eaten,
            is_outside: entry.is_outside,
            auto_oil_tsp: entry.auto_oil_tsp,
            source_tag: entry.source_tag || 'manual',
            nutrients: { ...normalizeNutrients(entry.nutrients) },
            sort_order: entry.sort_order,
          },
        ])
          .then((restored) => {
            if (activeDateRef.current === entry.log_date && restored[0]) {
              setEntries((prev) =>
                prev.some((i) => i.id === entry.id) ? prev : [...prev, restored[0]],
              )
              setSaveStatus('saved')
            }
          })
          .catch(() => {
            setSaveStatus('error')
          })
      },
    })
  }

  const copyFromYesterday = useCallback(
    async (slotFilter?: MealSlot) => {
      if (copyingYesterday) return
      const targetDate = activeDateRef.current
      const yesterdayKey = shiftDateKey(targetDate, -1)
      setCopyingYesterday(true)
      try {
        const yestEntries = await fetchEntriesForDate(userId, yesterdayKey)
        const filtered = slotFilter
          ? yestEntries.filter(
              (e) => normalizeMealSlot(e.meal_slot) === slotFilter,
            )
          : yestEntries

        if (filtered.length === 0) {
          onShowToast({
            id: generateId(),
            message: slotFilter
              ? 'No items found in this slot yesterday.'
              : 'No meals logged yesterday to copy.',
          })
          return
        }

        const inserted = await insertEntries(
          filtered.map((item, idx) => ({
            id: generateId(),
            user_id: userId,
            log_date: targetDate,
            meal_slot: normalizeMealSlot(item.meal_slot),
            food_id: item.food_id,
            recipe_id: item.recipe_id,
            title: item.title,
            quantity: item.quantity,
            unit: item.unit,
            grams_equiv: item.grams_equiv,
            is_eaten: false,
            is_outside: item.is_outside,
            auto_oil_tsp: item.auto_oil_tsp,
            source_tag: item.source_tag || 'copied',
            nutrients: { ...normalizeNutrients(item.nutrients) },
            sort_order: entries.length + idx,
          })),
        )

        if (activeDateRef.current === targetDate && inserted.length > 0) {
          setEntries((prev) => [...prev, ...inserted])
          setSaveStatus('saved')
          onShowToast({
            id: generateId(),
            message: `Copied ${inserted.length} item${inserted.length === 1 ? '' : 's'} as Planned`,
          })
        }
      } catch {
        setSaveStatus('error')
        onShowToast({
          id: generateId(),
          message: 'Could not copy yesterday’s meals.',
        })
      } finally {
        setCopyingYesterday(false)
      }
    },
    [copyingYesterday, entries.length, onShowToast, userId],
  )

  const handleSaveSlotToDefaultPlan = async (slot: MealSlot) => {
    const slotItems = groupedEntries[slot]
    if (slotItems.length === 0) return

    const planItems: DefaultPlanItem[] = slotItems.map((item) => ({
      id: generateId(),
      title: item.title,
      quantity: item.quantity > 0 ? item.quantity : 1,
      unit: item.unit || 'serving',
      is_outside: item.is_outside,
      nutrients: normalizeNutrients(item.nutrients),
      food_id: item.food_id,
      recipe_id: item.recipe_id,
      grams_equiv: item.grams_equiv,
      auto_oil_tsp: item.auto_oil_tsp,
      source_tag: item.source_tag || 'default_plan',
    }))

    setSaveStatus('saving')
    try {
      const updated = await upsertDefaultPlanSlot({
        userId,
        planType: dayType,
        mealSlot: slot,
        items: planItems,
      })
      onPlanUpdated(updated)
      setSaveStatus('saved')
      onShowToast({
        id: generateId(),
        message: `Saved to ${dayType} Default Plan`,
      })
    } catch {
      setSaveStatus('error')
      onShowToast({
        id: generateId(),
        message: 'Could not update Default Plan.',
      })
    }
  }

  useImperativeHandle(
    ref,
    () => ({
      openAddSheet: (slot) => setAddSheetSlot(slot ?? activeHourSlot),
      copyYesterdayAll: () => {
        void copyFromYesterday()
      },
      flushPendingSave,
      reloadCurrentDate: () => {
        setReloadTick((t) => t + 1)
      },
    }),
    [activeHourSlot, copyFromYesterday, flushPendingSave],
  )

  const waterTarget = activeTargets.water_ml || 3000
  const waterPct = Math.min(100, Math.round((waterMl / waterTarget) * 100))

  return (
    <div className="space-y-4">
      {/* Slim top header */}
      <header className="space-y-3 pt-1">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="truncate text-[17px] font-semibold tracking-tight text-[var(--text-primary)]">
                PlateLog
              </h1>
              <SaveStatusPill
                status={saveStatus}
                onRetry={() => {
                  if (pendingSnapshotRef.current) {
                    void flushPendingSave()
                  } else {
                    scheduleLogSave(buildSnapshot(), true)
                  }
                }}
              />
            </div>

            {/* Compact Prev / Date Picker / Next */}
            <div className="mt-1 flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  void switchDate(shiftDateKey(selectedDate, -1))
                }}
                aria-label="Previous day"
                className="inline-flex h-6 w-6 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)] active:scale-90"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>

              <label className="relative inline-flex cursor-pointer items-center gap-1 rounded-lg px-1.5 py-0.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]">
                <span className="tabular-nums">{formatFriendlyDate(selectedDate, todayKey)}</span>
                <Calendar className="h-3 w-3 text-[var(--text-muted)]" />
                <input
                  type="date"
                  value={selectedDate}
                  aria-label="Jump to date"
                  onChange={(e) => {
                    if (e.target.value) {
                      void switchDate(e.target.value)
                    }
                  }}
                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                />
              </label>

              <button
                type="button"
                onClick={() => {
                  void switchDate(shiftDateKey(selectedDate, 1))
                }}
                aria-label="Next day"
                className="inline-flex h-6 w-6 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)] active:scale-90"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>

              {selectedDate !== todayKey && (
                <button
                  type="button"
                  onClick={() => {
                    void switchDate(todayKey)
                  }}
                  className="ml-0.5 rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--accent-text)]"
                >
                  Today
                </button>
              )}
            </div>
          </div>

          {/* Persisted Workout / Rest pill toggle */}
          <div
            role="group"
            aria-label="Day type"
            className="theme-transition inline-flex shrink-0 items-center rounded-full border border-[var(--border)] bg-[var(--surface)] p-0.5"
          >
            <button
              type="button"
              onClick={() => handleToggleDayType('workout')}
              aria-pressed={dayType === 'workout'}
              className={`theme-transition inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium ${
                dayType === 'workout'
                  ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
              }`}
            >
              <Dumbbell className="h-3 w-3" />
              Workout
            </button>
            <button
              type="button"
              onClick={() => handleToggleDayType('rest')}
              aria-pressed={dayType === 'rest'}
              className={`theme-transition inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium ${
                dayType === 'rest'
                  ? 'bg-[var(--surface-elevated)] text-[var(--text-primary)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
              }`}
            >
              <Leaf className="h-3 w-3" />
              Rest
            </button>
          </div>
        </div>

        {/* 7-day dot strip */}
        <div className="theme-transition rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-1.5">
          <DayStrip
            selectedDate={selectedDate}
            onSelectDate={(key) => {
              void switchDate(key)
            }}
            activeDots={effectiveActivityDots}
          />
        </div>
      </header>

      {/* First-time onboarding setup card */}
      {!profile && (
        <section className="theme-transition flex items-center justify-between gap-3 rounded-3xl border border-[var(--accent)]/25 bg-[var(--accent-soft)] p-4">
          <div className="flex items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--surface)] text-[var(--accent-text)]">
              <SlidersHorizontal className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Set your daily targets
              </h2>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                Takes 20 seconds for Workout &amp; Rest macro goals.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenProfileEditor}
            className="shrink-0 rounded-xl bg-[var(--accent)] px-3 py-2 text-xs font-semibold text-[#062118] active:scale-95"
          >
            Set up
          </button>
        </section>
      )}

      {/* Error banner with Retry */}
      {loadError && (
        <section
          role="alert"
          className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--warn)]/30 bg-[var(--warn-soft)] px-4 py-3 text-xs text-[var(--warn)]"
        >
          <span className="flex items-center gap-2 min-w-0">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span className="truncate">{loadError}</span>
          </span>
          <button
            type="button"
            onClick={() => {
              setReloadTick((t) => t + 1)
            }}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[var(--surface)] px-2.5 py-1 font-semibold text-[var(--text-primary)]"
          >
            <RefreshCw className="h-3 w-3" />
            Retry
          </button>
        </section>
      )}

      {loading ? (
        <TodaySkeleton />
      ) : (
        <>
          {/* Hero Balance Card */}
          <section className="theme-transition rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5">
            <div className="flex flex-col items-center">
              <CalorieRing
                consumed={consumed.calories}
                target={activeTargets.calories}
                showConsumed={showConsumedMacros}
                onToggle={() => setShowConsumedMacros((prev) => !prev)}
              />

              {/* Subtle target readout */}
              <div className="tabular-nums mt-2 flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
                <span>Eaten {formatKcal(consumed.calories)}</span>
                <span aria-hidden="true">·</span>
                <span>Target {formatKcal(activeTargets.calories)} kcal</span>
                <button
                  type="button"
                  onClick={() => setShowConsumedMacros((prev) => !prev)}
                  className="ml-1 rounded-full border border-[var(--border)] bg-[var(--surface-subtle)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  {showConsumedMacros ? 'Eaten' : 'Remaining'}
                </button>
              </div>

              {/* 4 thin macro micro-bars (tap to flip Eaten / Remaining) */}
              <button
                type="button"
                onClick={() => setShowConsumedMacros((prev) => !prev)}
                aria-label="Toggle eaten or remaining macro targets"
                className="mt-5 grid w-full grid-cols-2 gap-x-4 gap-y-3 text-left"
              >
                <MacroMicroBar
                  label="Protein"
                  consumed={consumed.protein_g}
                  target={activeTargets.protein_g}
                  showRemaining={!showConsumedMacros}
                />
                <MacroMicroBar
                  label="Carbs"
                  consumed={consumed.carbs_g}
                  target={activeTargets.carbs_g}
                  showRemaining={!showConsumedMacros}
                />
                <MacroMicroBar
                  label="Fats"
                  consumed={consumed.fat_g}
                  target={activeTargets.fat_g}
                  showRemaining={!showConsumedMacros}
                />
                <MacroMicroBar
                  label="Fiber"
                  consumed={consumed.fiber_g}
                  target={activeTargets.fiber_g}
                  showRemaining={!showConsumedMacros}
                />
              </button>

              {/* Slim single-line Water Strip */}
              <div className="mt-4 flex w-full items-center justify-between gap-2 rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2">
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <Droplets className="h-3.5 w-3.5 shrink-0 text-[var(--accent-text)]" />
                  <div className="min-w-0 flex-1">
                    <div className="tabular-nums flex items-baseline gap-1 text-[11px]">
                      <span className="font-semibold text-[var(--text-primary)]">
                        {waterMl.toLocaleString('en-IN')}
                      </span>
                      <span className="text-[var(--text-muted)]">
                        / {waterTarget.toLocaleString('en-IN')} ml
                      </span>
                    </div>
                    <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-[var(--border-strong)]">
                      <div
                        className="h-full rounded-full bg-[var(--accent)] transition-all duration-250"
                        style={{ width: `${waterPct}%` }}
                      />
                    </div>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleAdjustWater(-250)}
                    disabled={waterMl <= 0}
                    className="tabular-nums rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-[10px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40 active:scale-95"
                  >
                    −250
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAdjustWater(250)}
                    className="tabular-nums rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-[10px] font-medium text-[var(--text-primary)] hover:border-[var(--accent)]/50 active:scale-95"
                  >
                    +250
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAdjustWater(500)}
                    className="tabular-nums rounded-lg bg-[var(--accent-soft)] px-2 py-1 text-[10px] font-semibold text-[var(--accent-text)] active:scale-95"
                  >
                    +500
                  </button>
                </div>
              </div>
            </div>
          </section>

          {/* Compact row: Bodyweight pill, optional Supplements, Daily Note toggle */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <label className="theme-transition inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs">
                <Scale className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.1"
                  placeholder="Weight"
                  aria-label="Daily bodyweight in kg"
                  value={bodyweightInput}
                  onChange={(e) => handleBodyweightChange(e.target.value)}
                  onBlur={() => {
                    void flushPendingSave()
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.currentTarget.blur()
                    }
                  }}
                  className="tabular-nums w-14 bg-transparent text-xs font-medium text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
                />
                <span className="text-[11px] text-[var(--text-muted)]">kg</span>
              </label>

              {supplements.map((supp) => {
                const done = Boolean(supplementsDone[supp.id])
                return (
                  <button
                    key={supp.id}
                    type="button"
                    onClick={() => handleToggleSupplement(supp.id)}
                    aria-pressed={done}
                    className={`theme-transition inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-[11px] font-medium active:scale-95 ${
                      done
                        ? 'border-[var(--accent)]/40 bg-[var(--accent-soft)] text-[var(--accent-text)]'
                        : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                    }`}
                  >
                    {done && <Check className="h-3 w-3 stroke-[2.5]" />}
                    {supp.label}
                  </button>
                )
              })}

              <button
                type="button"
                onClick={() => setNoteOpen((prev) => !prev)}
                className={`theme-transition inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11px] font-medium ${
                  noteOpen || dailyNote.trim().length > 0
                    ? 'border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--text-primary)]'
                    : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                }`}
              >
                <NotebookPen className="h-3.5 w-3.5" />
                Note
              </button>
            </div>

            {noteOpen && (
              <textarea
                rows={2}
                value={dailyNote}
                onChange={(e) => handleDailyNoteChange(e.target.value)}
                onBlur={() => {
                  void flushPendingSave()
                }}
                placeholder="Energy, digestion, cravings, or quick note..."
                className="theme-transition w-full resize-none rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-xs leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
              />
            )}
          </div>

          {/* Quick Copy from Yesterday prompt when empty */}
          {entries.length === 0 && (
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3">
              <p className="text-xs text-[var(--text-secondary)]">
                Empty day. Copy yesterday&apos;s meals as Planned?
              </p>
              <button
                type="button"
                disabled={copyingYesterday}
                onClick={() => {
                  void copyFromYesterday()
                }}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface-elevated)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] active:scale-95 disabled:opacity-50"
              >
                {copyingYesterday ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                Copy
              </button>
            </div>
          )}

          {/* 5 Canonical Time-Aware Meal Cards */}
          <div className="space-y-3">
            {MEAL_SLOTS.map((slotMeta) => (
              <MealSlotCard
                key={slotMeta.id}
                meta={slotMeta}
                entries={groupedEntries[slotMeta.id]}
                yesterdayCount={yesterdayCounts[slotMeta.id]}
                expanded={isSlotExpanded(slotMeta.id)}
                onToggleExpand={() =>
                  setExpandedOverrides((prev) => ({
                    ...prev,
                    [slotMeta.id]: !isSlotExpanded(slotMeta.id),
                  }))
                }
                onToggleEaten={(entry) => {
                  void handleToggleEaten(entry)
                }}
                onEditEntry={setEditingEntry}
                onAddToSlot={(slot) => setAddSheetSlot(slot)}
                onCopySlotFromYesterday={(slot) => {
                  void copyFromYesterday(slot)
                }}
                onSaveSlotToDefaultPlan={(slot) => {
                  void handleSaveSlotToDefaultPlan(slot)
                }}
              />
            ))}
          </div>
        </>
      )}

      {/* Slide-up 3-layer Food Picker sheet */}
      <FoodPickerSheet
        open={addSheetSlot !== null}
        mode="entry"
        userId={userId}
        initialSlot={addSheetSlot ?? activeHourSlot}
        subtitle={`Logging for ${selectedDate}`}
        foods={foods}
        recipes={recipes}
        recentFreq={recentFreq}
        customMeasures={customMeasures}
        oilStyle={profile?.oil_style ?? 'normal'}
        onClose={() => setAddSheetSlot(null)}
        onPick={handleAddEntry}
        onFoodCached={onFoodCached}
        onOpenCustomFood={onOpenCustomFood}
        onOpenRecipeBuilder={onOpenRecipeBuilder}
        onRecipeSaved={onRecipeSaved}
        onOpenScan={onOpenScan}
      />

      {/* Slide-up Edit Entry sheet */}
      <EditEntrySheet
        entry={editingEntry}
        foods={foods}
        recipes={recipes}
        customMeasures={customMeasures}
        oilStyle={profile?.oil_style ?? 'normal'}
        onClose={() => setEditingEntry(null)}
        onSave={handleSaveEditedEntry}
        onDelete={handleDeleteEntry}
      />
    </div>
  )
})

function MacroMicroBar({
  label,
  consumed,
  target,
  showRemaining = false,
}: {
  label: string
  consumed: number
  target: number
  showRemaining?: boolean
}) {
  const balance = computeBalance(consumed, target)
  const pct = Math.min(100, Math.round(balance.ratio * 100))

  return (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between gap-2 text-[11px]">
        <span className="font-medium text-[var(--text-secondary)]">{label}</span>
        <span
          className={`tabular-nums font-medium ${
            balance.isOver ? 'text-[var(--warn)]' : 'text-[var(--text-primary)]'
          }`}
        >
          {showRemaining ? (
            balance.isOver ? (
              <>
                +{formatGrams(balance.over)}g{' '}
                <span className="text-[10px] opacity-85">over</span>
              </>
            ) : (
              <>
                {formatGrams(balance.remaining)}g{' '}
                <span className="text-[var(--text-muted)]">left</span>
              </>
            )
          ) : (
            <>
              {formatGrams(balance.consumed)}
              <span className="text-[var(--text-muted)]">
                {' '}
                / {Math.round(balance.target)}g
              </span>
            </>
          )}
        </span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--border-strong)]">
        <div
          className="h-full rounded-full transition-all duration-250 ease-out"
          style={{
            width: `${pct}%`,
            backgroundColor: balance.isOver ? 'var(--warn)' : 'var(--accent)',
          }}
        />
      </div>
    </div>
  )
}

function SaveStatusPill({
  status,
  onRetry,
}: {
  status: SaveStatus
  onRetry: () => void
}) {
  if (status === 'error') {
    return (
      <button
        type="button"
        onClick={onRetry}
        className="inline-flex items-center gap-1 rounded-full bg-[var(--warn-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--warn)]"
      >
        <span className="h-1.5 w-1.5 rounded-full bg-[var(--warn)]" aria-hidden="true" />
        Retry
      </button>
    )
  }

  const label =
    status === 'saving' ? 'Saving...' : status === 'saved' ? 'Saved' : 'Ready'

  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-muted)]">
      <span
        className={`h-1.5 w-1.5 rounded-full ${
          status === 'saving'
            ? 'animate-pulse bg-[var(--accent)]'
            : 'bg-[var(--accent)]'
        }`}
        aria-hidden="true"
      />
      {label}
    </span>
  )
}
