import {
  AlertTriangle,
  BookmarkPlus,
  Check,
  ChevronDown,
  ChevronUp,
  Loader2,
  Minus,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { BottomSheet } from '../../components/BottomSheet'
import {
  insertEntries,
  upsertDefaultPlanSlot,
  upsertScanMemory,
  upsertUserFood,
} from '../../lib/data'
import { CUSTOM_UNIT_PRESETS } from '../../lib/foodUnits'
import { releaseScanImages, type PreparedScanImage } from '../../lib/imagePrep'
import { generateId, MEAL_SLOTS } from '../../lib/meals'
import { formatGrams, formatKcal, safeNum } from '../../lib/nutrition'
import { auditEnergy449AndOcr, auditFiberVsCarbs, runFullDraftAudit } from '../../lib/scanAudit'
import { callRemotePatchApi } from '../../lib/scanClient'
import {
  matchAllPlateComponents,
  matchDetectedComponent,
  recomputeDraftItem,
  scaleNutritionLabel,
  type MatchContext,
  type ScanDraftItem,
} from '../../lib/scanMatcher'
import { applyLocalPatch } from '../../lib/scanPatcher'
import type {
  CustomMeasures,
  DayType,
  DefaultPlanItem,
  DietDefaultPlan,
  DietFood,
  DietRecipe,
  DietScanMemory,
  MealSlot,
  NutrientValues,
} from '../../types/database'
import type {
  DetectedNutritionLabel,
  ScanResultPayload,
} from '../../types/scan'

interface ScanReviewSheetProps {
  open: boolean
  userId: string
  selectedDate: string
  defaultMealSlot: MealSlot
  result: ScanResultPayload | null
  images: PreparedScanImage[]
  foods: DietFood[]
  recipes: DietRecipe[]
  memory: DietScanMemory[]
  defaultPlans: DietDefaultPlan[]
  customMeasures: CustomMeasures
  oilStyle: string
  onClose: () => void
  onLogged: (count: number) => void
  onFoodSaved: (food: DietFood) => void
  onPlanUpdated: (plan: DietDefaultPlan) => void
  onMemorySaved: (row: DietScanMemory) => void
  onRetake: () => void
  onToast: (message: string) => void
}

const SOURCE_LABELS: Record<ScanDraftItem['sourceTag'], string> = {
  indian_starter: 'Matched',
  custom: 'Matched',
  open_food_facts: 'Matched',
  usda: 'Matched',
  recipe: 'Recipe',
  weighed: 'Weighed',
  label: 'Label',
  memory: 'Remembered',
  ai_estimate: 'Auto-est',
}

export function ScanReviewSheet(props: ScanReviewSheetProps) {
  return (
    <BottomSheet
      open={props.open && Boolean(props.result)}
      confirmDismissMessage="Discard this scan review? Your photo will be cleared."
      onClose={() => {
        releaseScanImages(props.images)
        props.onClose()
      }}
      title={
        props.result?.detected_mode === 'nutrition_label'
          ? 'Verify nutrition label'
          : props.result?.detected_mode === 'diet_chart'
            ? 'Import diet chart'
            : props.result?.detected_mode === 'kitchen_scale'
              ? 'Weighed food scan'
              : 'Review scanned meal'
      }
      subtitle={props.result?.summary || 'Check portions before logging'}
    >
      {props.open && props.result && (
        <ScanReviewBody
          key={props.result.summary + (props.images[0]?.bytes ?? 0)}
          {...props}
          result={props.result}
        />
      )}
    </BottomSheet>
  )
}

function ScanReviewBody({
  userId,
  selectedDate,
  defaultMealSlot,
  result,
  images,
  foods,
  recipes,
  memory,
  defaultPlans,
  customMeasures,
  oilStyle,
  onClose,
  onLogged,
  onFoodSaved,
  onPlanUpdated,
  onMemorySaved,
  onRetake,
  onToast,
}: ScanReviewSheetProps & { result: ScanResultPayload }) {
  const matchCtx: MatchContext = useMemo(
    () => ({
      foods,
      recipes,
      memory,
      customMeasures,
      oilStyle,
      defaultMealSlot,
      scanMode: result.detected_mode,
      scaleGrams: result.scale_grams,
    }),
    [customMeasures, defaultMealSlot, foods, memory, oilStyle, recipes, result.detected_mode, result.scale_grams],
  )

  // Hard cleanup when review body unmounts
  const imagesRef = useRef<PreparedScanImage[]>(images)
  useEffect(() => {
    imagesRef.current = images
    return () => {
      releaseScanImages(imagesRef.current)
    }
  }, [images])

  // Plate / Scale state (single initial match so basePortions IDs match draftItems IDs)
  const [initialMatched] = useState<ScanDraftItem[]>(() =>
    matchAllPlateComponents(result.plate_items, matchCtx),
  )
  const [draftItems, setDraftItems] = useState<ScanDraftItem[]>(initialMatched)
  const basePortions = useMemo(() => {
    const map: Record<string, { quantity: number; unit: string }> = {}
    for (const d of initialMatched) {
      map[d.id] = { quantity: d.quantity, unit: d.unit }
    }
    return map
  }, [initialMatched])
  const [activePinId, setActivePinId] = useState<string | null>(
    result.plate_items[0]?.id ?? null,
  )
  const [previewExpanded, setPreviewExpanded] = useState(true)
  const [selectedClarifications, setSelectedClarifications] = useState<
    Record<string, string>
  >(() => {
    const initial: Record<string, string> = {}
    for (const c of result.clarifications) {
      initial[c.id] = c.default_option_id
    }
    return initial
  })

  // Quick patch bar
  const [patchText, setPatchText] = useState('')
  const [patchFeedback, setPatchFeedback] = useState<string | null>(null)
  const [needsRemotePatch, setNeedsRemotePatch] = useState(false)
  const [patchingRemote, setPatchingRemote] = useState(false)

  // Label mode state
  const initLabel: DetectedNutritionLabel = result.label_data ?? {
    product_name: 'Scanned Product',
    serving_size_label: '1 serving',
    serving_size_g: 100,
    basis: 'per_100g',
    calories: 0,
    protein_g: 0,
    carbs_g: 0,
    fat_g: 0,
    fiber_g: 0,
    confidence: 'medium',
  }
  const [labelName, setLabelName] = useState(initLabel.product_name)
  const [labelBasis, setLabelBasis] = useState<'per_serving' | 'per_100g'>(
    initLabel.basis === 'per_serving' ? 'per_serving' : 'per_100g',
  )
  const [labelServingG, setLabelServingG] = useState(
    String(initLabel.serving_size_g ?? 100),
  )
  const [labelMacros, setLabelMacros] = useState<NutrientValues>(() =>
    scaleNutritionLabel(
      initLabel,
      initLabel.basis === 'per_serving' ? 'per_serving' : 'per_100g',
    ),
  )

  // Diet chart mode state
  const [chartDraft, setChartDraft] = useState(() =>
    result.chart_items.map((item) => ({ ...item, included: true })),
  )
  const [chartPlanType, setChartPlanType] = useState<DayType>('workout')

  const [mealSlot, setMealSlot] = useState<MealSlot>(defaultMealSlot)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const auditWarnings = useMemo(() => runFullDraftAudit(draftItems), [draftItems])
  const labelWarnings = useMemo(
    () => [
      ...auditEnergy449AndOcr(labelMacros, 'Label'),
      ...auditFiberVsCarbs(labelMacros, 'Label'),
    ],
    [labelMacros],
  )

  const totalKcal = draftItems
    .filter((i) => i.included)
    .reduce((sum, i) => sum + i.nutrients.calories, 0)
  const totalP = draftItems
    .filter((i) => i.included)
    .reduce((sum, i) => sum + i.nutrients.protein_g, 0)

  const saveLearnedPreference = async (
    patternKey: string,
    correction: Record<string, unknown>,
  ) => {
    try {
      const saved = await upsertScanMemory({
        userId,
        patternKey,
        correction,
      })
      onMemorySaved(saved)
      onToast('Remembered for next time')
    } catch {
      // Non-fatal background learning
    }
  }

  const handleApplyClarification = (
    clarificationId: string,
    componentId: string,
    optionId: string,
  ) => {
    const clar = result.clarifications.find((c) => c.id === clarificationId)
    const option = clar?.options.find((o) => o.id === optionId)
    const comp = result.plate_items.find((p) => p.id === componentId)
    if (!option || !comp) return

    setSelectedClarifications((prev) => ({ ...prev, [clarificationId]: optionId }))
    const updated = matchDetectedComponent(comp, matchCtx, {
      forcedSwapQuery: option.swap_query,
      forcedOrigin:
        option.origin_hint === 'outside'
          ? 'outside'
          : option.origin_hint === 'home'
            ? 'home'
            : undefined,
      forcedGrams: option.estimated_grams,
    })

    setDraftItems((prev) => prev.map((item) => (item.id === componentId ? updated : item)))

    void saveLearnedPreference(updated.patternKey, {
      matched_food_id: updated.foodId,
      matched_recipe_id: updated.recipeId,
      preferred_title: updated.title,
      preferred_origin: updated.isOutside ? 'outside' : 'home',
      updated_reason: option.label,
    })
  }

  const updateItem = (id: string, fn: (item: ScanDraftItem) => ScanDraftItem) => {
    setDraftItems((prev) => prev.map((item) => (item.id === id ? fn(item) : item)))
  }

  const handleLocalPatchSubmit = () => {
    const trimmed = patchText.trim()
    if (!trimmed) return
    const res = applyLocalPatch(trimmed, draftItems, matchCtx)
    if (res.handled) {
      setDraftItems(res.items)
      setPatchFeedback(res.summary)
      setNeedsRemotePatch(false)
      setPatchText('')
    } else {
      setPatchFeedback('Couldn’t parse locally — try "Smart tweak" below or edit directly.')
      setNeedsRemotePatch(true)
    }
  }

  const handleRemotePatch = async () => {
    const trimmed = patchText.trim()
    if (!trimmed || patchingRemote) return
    setPatchingRemote(true)
    try {
      const { ops, summary } = await callRemotePatchApi({
        patchText: trimmed,
        items: draftItems.map((d) => ({
          id: d.id,
          title: d.title,
          quantity: d.quantity,
          unit: d.unit,
          is_outside: d.isOutside,
        })),
      })

      let next = draftItems.map((d) => ({ ...d }))
      for (const op of ops) {
        const idx = next.findIndex((d) => d.id === op.id)
        if (idx < 0) continue
        const old = next[idx]
        if (op.type === 'remove') next[idx] = { ...old, included: false }
        else if (op.type === 'set_qty' && Number(op.value) > 0) {
          next[idx] = recomputeDraftItem({ ...old, quantity: Number(op.value) }, customMeasures, oilStyle)
        } else if (op.type === 'add_qty' && Number(op.value) !== 0) {
          next[idx] = recomputeDraftItem(
            { ...old, quantity: Math.max(0.25, old.quantity + Number(op.value)) },
            customMeasures,
            oilStyle,
          )
        } else if (op.type === 'set_origin') {
          next[idx] = recomputeDraftItem(
            { ...old, isOutside: op.value === 'outside', oilOverrideTsp: null },
            customMeasures,
            oilStyle,
          )
        } else if (op.type === 'set_oil') {
          next[idx] = recomputeDraftItem(
            { ...old, oilOverrideTsp: Math.max(0, Number(op.value) || 0) },
            customMeasures,
            oilStyle,
          )
        } else if (op.type === 'swap' && typeof op.value === 'string') {
          const comp = result.plate_items.find((p) => p.id === op.id)
          if (comp) {
            next[idx] = matchDetectedComponent(comp, matchCtx, { forcedSwapQuery: op.value })
          }
        }
      }
      setDraftItems(next)
      setPatchFeedback(summary)
      setNeedsRemotePatch(false)
      setPatchText('')
    } catch (err) {
      setPatchFeedback(err instanceof Error ? err.message : 'Smart tweak failed.')
    } finally {
      setPatchingRemote(false)
    }
  }

  const handleLogPlate = async () => {
    const selected = draftItems.filter((i) => i.included)
    if (selected.length === 0 || saving) return
    setSaving(true)
    setError(null)
    try {
      await insertEntries(
        selected.map((item, idx) => ({
          id: generateId(),
          user_id: userId,
          log_date: selectedDate,
          meal_slot: mealSlot,
          food_id: item.foodId,
          recipe_id: item.recipeId,
          title: item.title,
          quantity: item.quantity,
          unit: item.unit,
          grams_equiv: item.gramsEquiv,
          is_eaten: true,
          is_outside: item.isOutside,
          auto_oil_tsp: item.autoOilTsp > 0 ? item.autoOilTsp : null,
          source_tag: item.sourceTag,
          nutrients: {
            calories: Number(item.nutrients.calories.toFixed(1)),
            protein_g: Number(item.nutrients.protein_g.toFixed(1)),
            carbs_g: Number(item.nutrients.carbs_g.toFixed(1)),
            fat_g: Number(item.nutrients.fat_g.toFixed(1)),
            fiber_g: Number(item.nutrients.fiber_g.toFixed(1)),
          },
          sort_order: idx,
        })),
      )
      releaseScanImages(imagesRef.current)
      onLogged(selected.length)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not log scanned items.')
    } finally {
      setSaving(false)
    }
  }

  const handleSaveLabel = async (logToday: boolean) => {
    if (saving) return
    const name = labelName.trim()
    if (!name) {
      setError('Enter a product name.')
      return
    }
    const servingG = Math.max(1, safeNum(labelServingG) || 100)
    const per100Factor = labelBasis === 'per_serving' ? 100 / servingG : 1
    const per100g: NutrientValues = {
      calories: Number((labelMacros.calories * per100Factor).toFixed(1)),
      protein_g: Number((labelMacros.protein_g * per100Factor).toFixed(1)),
      carbs_g: Number((labelMacros.carbs_g * per100Factor).toFixed(1)),
      fat_g: Number((labelMacros.fat_g * per100Factor).toFixed(1)),
      fiber_g: Number((labelMacros.fiber_g * per100Factor).toFixed(1)),
    }

    setSaving(true)
    setError(null)
    try {
      const savedFood = await upsertUserFood({
        userId,
        name,
        category: 'packaged',
        defaultState: 'ready',
        per100g,
        units: CUSTOM_UNIT_PRESETS[0].buildUnits(servingG),
        source: 'label',
      })
      onFoodSaved(savedFood)

      if (logToday) {
        const logMacros: NutrientValues =
          labelBasis === 'per_serving'
            ? labelMacros
            : {
                calories: Number(((per100g.calories * servingG) / 100).toFixed(1)),
                protein_g: Number(((per100g.protein_g * servingG) / 100).toFixed(1)),
                carbs_g: Number(((per100g.carbs_g * servingG) / 100).toFixed(1)),
                fat_g: Number(((per100g.fat_g * servingG) / 100).toFixed(1)),
                fiber_g: Number(((per100g.fiber_g * servingG) / 100).toFixed(1)),
              }
        await insertEntries([
          {
            id: generateId(),
            user_id: userId,
            log_date: selectedDate,
            meal_slot: mealSlot,
            food_id: savedFood.id,
            recipe_id: null,
            title: name,
            quantity: 1,
            unit: 'serving',
            grams_equiv: servingG,
            is_eaten: true,
            is_outside: false,
            auto_oil_tsp: null,
            source_tag: 'label',
            nutrients: { ...logMacros },
            sort_order: 0,
          },
        ])
        releaseScanImages(imagesRef.current)
        onLogged(1)
      } else {
        releaseScanImages(imagesRef.current)
        onToast('Saved to Food Library · Photo cleared')
        onClose()
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save label.')
    } finally {
      setSaving(false)
    }
  }

  const handleSaveChart = async (destination: 'today' | 'plan') => {
    const selected = chartDraft.filter((c) => c.included)
    if (selected.length === 0 || saving) return
    setSaving(true)
    setError(null)
    try {
      if (destination === 'today') {
        await insertEntries(
          selected.map((item, idx) => ({
            id: generateId(),
            user_id: userId,
            log_date: selectedDate,
            meal_slot: item.meal_slot,
            title: item.title,
            quantity: item.quantity > 0 ? item.quantity : 1,
            unit: item.unit || 'serving',
            is_eaten: false,
            is_outside: false,
            source_tag: 'diet_chart',
            nutrients: {
              calories: safeNum(item.nutrients?.calories),
              protein_g: safeNum(item.nutrients?.protein_g),
              carbs_g: safeNum(item.nutrients?.carbs_g),
              fat_g: safeNum(item.nutrients?.fat_g),
              fiber_g: safeNum(item.nutrients?.fiber_g),
            },
            sort_order: idx,
          })),
        )
        releaseScanImages(imagesRef.current)
        onLogged(selected.length)
      } else {
        for (const slot of MEAL_SLOTS) {
          const slotRows = selected.filter((c) => c.meal_slot === slot.id)
          if (slotRows.length === 0) continue
          const existing =
            defaultPlans.find(
              (p) => p.plan_type === chartPlanType && p.meal_slot === slot.id,
            )?.items ?? []
          const additions: DefaultPlanItem[] = slotRows.map((c) => ({
            id: generateId(),
            title: c.title,
            quantity: c.quantity > 0 ? c.quantity : 1,
            unit: c.unit || 'serving',
            is_outside: false,
            nutrients: {
              calories: safeNum(c.nutrients?.calories),
              protein_g: safeNum(c.nutrients?.protein_g),
              carbs_g: safeNum(c.nutrients?.carbs_g),
              fat_g: safeNum(c.nutrients?.fat_g),
              fiber_g: safeNum(c.nutrients?.fiber_g),
            },
            source_tag: 'diet_chart',
          }))
          const updated = await upsertDefaultPlanSlot({
            userId,
            planType: chartPlanType,
            mealSlot: slot.id,
            items: [...existing, ...additions],
          })
          onPlanUpdated(updated)
        }
        releaseScanImages(imagesRef.current)
        onToast(`Saved to ${chartPlanType} Default Plan · Photo cleared`)
        onClose()
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save diet chart.')
    } finally {
      setSaving(false)
    }
  }

  // --- NUTRITION LABEL MODE ---
  if (result.detected_mode === 'nutrition_label') {
    return (
      <div className="space-y-4">
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
            Product name
          </span>
          <input
            type="text"
            value={labelName}
            onChange={(e) => setLabelName(e.target.value)}
            className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3.5 py-2.5 text-sm text-[var(--text-primary)]"
          />
        </label>

        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] p-1">
            {(['per_serving', 'per_100g'] as const).map((basis) => (
              <button
                key={basis}
                type="button"
                onClick={() => {
                  if (basis === labelBasis) return
                  const sg = Math.max(1, safeNum(labelServingG) || 100)
                  const factor = basis === 'per_100g' ? 100 / sg : sg / 100
                  setLabelMacros({
                    calories: Number((labelMacros.calories * factor).toFixed(1)),
                    protein_g: Number((labelMacros.protein_g * factor).toFixed(1)),
                    carbs_g: Number((labelMacros.carbs_g * factor).toFixed(1)),
                    fat_g: Number((labelMacros.fat_g * factor).toFixed(1)),
                    fiber_g: Number((labelMacros.fiber_g * factor).toFixed(1)),
                  })
                  setLabelBasis(basis)
                }}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
                  labelBasis === basis
                    ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                    : 'text-[var(--text-muted)]'
                }`}
              >
                {basis === 'per_serving' ? 'Per serving' : 'Per 100g'}
              </button>
            ))}
          </div>

          <label className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
            Serving
            <input
              type="number"
              inputMode="numeric"
              value={labelServingG}
              onChange={(e) => setLabelServingG(e.target.value)}
              className="tabular-nums w-14 rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-2 py-1 text-center text-xs text-[var(--text-primary)]"
            />
            g
          </label>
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
          ).map(([key, lbl]) => (
            <label key={key} className="block">
              <span className="mb-1 block text-[10px] text-[var(--text-muted)]">
                {lbl}
              </span>
              <input
                type="number"
                inputMode="decimal"
                value={labelMacros[key]}
                onChange={(e) =>
                  setLabelMacros((prev) => ({
                    ...prev,
                    [key]: safeNum(e.target.value),
                  }))
                }
                className="tabular-nums w-full rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-2 py-2 text-xs text-[var(--text-primary)]"
              />
            </label>
          ))}
        </div>

        {/* 4/4/9 sanity pill */}
        <div
          className={`rounded-xl border px-3 py-2 text-[11px] ${
            labelWarnings.length > 0
              ? 'border-[var(--warn)]/30 bg-[var(--warn-soft)] text-[var(--warn)]'
              : 'border-[var(--accent)]/25 bg-[var(--accent-soft)] text-[var(--accent-text)]'
          }`}
        >
          {labelWarnings.length > 0
            ? labelWarnings.map((w) => w.message).join(' ')
            : '4/4/9 energy check looks consistent.'}
        </div>

        {error && <p className="text-xs text-[var(--warn)]">{error}</p>}

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={saving}
            onClick={() => {
              void handleSaveLabel(false)
            }}
            className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-3 text-xs font-semibold text-[var(--text-primary)]"
          >
            Save to Library
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => {
              void handleSaveLabel(true)
            }}
            className="rounded-xl bg-[var(--accent)] px-3 py-3 text-xs font-semibold text-[#062118]"
          >
            Save &amp; Log Today
          </button>
        </div>
      </div>
    )
  }

  // --- DIET CHART MODE ---
  if (result.detected_mode === 'diet_chart') {
    return (
      <div className="space-y-4">
        {chartDraft.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)]">
            No readable meal lines were found. Try retaking with sharper lighting.
          </p>
        ) : (
          <ul className="divide-y divide-[var(--border)] rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3">
            {chartDraft.map((item) => (
              <li key={item.id} className="flex items-center gap-3 py-2.5">
                <button
                  type="button"
                  onClick={() =>
                    setChartDraft((prev) =>
                      prev.map((c) =>
                        c.id === item.id ? { ...c, included: !c.included } : c,
                      ),
                    )
                  }
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                    item.included
                      ? 'border-[var(--accent)] bg-[var(--accent)] text-[#062118]'
                      : 'border-[var(--border-strong)]'
                  }`}
                >
                  {item.included && <Check className="h-3 w-3 stroke-[3]" />}
                </button>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium text-[var(--text-primary)]">
                    {item.title}
                  </p>
                  <p className="text-[11px] capitalize text-[var(--text-muted)]">
                    {item.meal_slot} · {item.quantity} {item.unit}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}

        <div className="flex items-center gap-2">
          <select
            value={chartPlanType}
            onChange={(e) => setChartPlanType(e.target.value as DayType)}
            className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
          >
            <option value="workout">Workout Default Plan</option>
            <option value="rest">Rest Default Plan</option>
          </select>
          <button
            type="button"
            disabled={saving}
            onClick={() => {
              void handleSaveChart('plan')
            }}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface-elevated)] px-3 py-2 text-xs font-semibold text-[var(--text-primary)]"
          >
            <BookmarkPlus className="h-3.5 w-3.5" />
            Save to Plan
          </button>
        </div>

        {error && <p className="text-xs text-[var(--warn)]">{error}</p>}

        <button
          type="button"
          disabled={saving}
          onClick={() => {
            void handleSaveChart('today')
          }}
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-3 text-sm font-semibold text-[#062118]"
        >
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Add to Today (Planned)'}
        </button>
      </div>
    )
  }

  // --- PLATE & KITCHEN SCALE MODES ---
  const primaryImage = images[0]
  return (
    <div className="space-y-4">
      {/* Temporary interactive photo pins */}
      {primaryImage?.previewUrl && (
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)] p-2">
          <button
            type="button"
            onClick={() => setPreviewExpanded((p) => !p)}
            className="mb-1.5 flex w-full items-center justify-between px-1.5 text-[11px] font-medium text-[var(--text-secondary)]"
          >
            <span>Photo pins (RAM only)</span>
            {previewExpanded ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>
          {previewExpanded && (
            <div className="relative overflow-hidden rounded-xl bg-black/20">
              <img
                src={primaryImage.previewUrl}
                alt="Scanned meal preview"
                className="max-h-56 w-full object-cover"
              />
              {draftItems.map((item, idx) => {
                if (item.pinX === null || item.pinY === null || !item.included) return null
                const isActive = activePinId === item.id
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActivePinId(item.id)}
                    style={{
                      left: `${Math.min(92, Math.max(8, item.pinX))}%`,
                      top: `${Math.min(90, Math.max(10, item.pinY))}%`,
                    }}
                    className={`tabular-nums absolute flex h-6 w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full text-[11px] font-bold shadow-md transition-transform ${
                      isActive
                        ? 'scale-115 bg-[var(--accent)] text-[#062118] ring-2 ring-white'
                        : 'bg-black/75 text-white ring-1 ring-white/50'
                    }`}
                  >
                    {idx + 1}
                  </button>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* Selective high-swing clarification cards (max 1-2) */}
      {result.clarifications.map((clar) => (
        <div
          key={clar.id}
          className="rounded-2xl border border-[var(--accent)]/30 bg-[var(--accent-soft)] p-3"
        >
          <p className="text-xs font-semibold text-[var(--text-primary)]">
            {clar.question}
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {clar.options.map((opt) => {
              const active = selectedClarifications[clar.id] === opt.id
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() =>
                    handleApplyClarification(clar.id, clar.component_id, opt.id)
                  }
                  className={`rounded-full px-3 py-1 text-[11px] font-medium transition-colors ${
                    active
                      ? 'bg-[var(--accent)] text-[#062118]'
                      : 'border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--text-primary)]'
                  }`}
                >
                  {opt.label}
                </button>
              )
            })}
          </div>
        </div>
      ))}

      {/* Non-blocking sanity audit warnings */}
      {auditWarnings.length > 0 && (
        <div className="space-y-1.5 rounded-2xl border border-[var(--warn)]/30 bg-[var(--warn-soft)] px-3.5 py-2.5 text-[11px] text-[var(--warn)]">
          {auditWarnings.map((w) => (
            <div key={w.id} className="flex items-start justify-between gap-2">
              <span className="flex items-start gap-1.5">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                {w.message}
              </span>
              {w.kind === 'overlap' && w.relatedItemId && (
                <button
                  type="button"
                  onClick={() =>
                    updateItem(w.relatedItemId!, (item) => ({ ...item, included: false }))
                  }
                  className="shrink-0 font-semibold underline"
                >
                  Remove
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Clean draft item rows */}
      <div className="space-y-2">
        {draftItems.map((item, idx) => {
          const isActive = activePinId === item.id
          return (
            <div
              key={item.id}
              onClick={() => setActivePinId(item.id)}
              className={`theme-transition rounded-2xl border p-3 ${
                isActive
                  ? 'border-[var(--accent)]/45 bg-[var(--surface-elevated)]'
                  : 'border-[var(--border)] bg-[var(--surface-subtle)]'
              } ${item.included ? '' : 'opacity-45'}`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 flex-1 items-start gap-2.5">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation()
                      updateItem(item.id, (prev) => ({
                        ...prev,
                        included: !prev.included,
                      }))
                    }}
                    className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                      item.included
                        ? 'border-[var(--accent)] bg-[var(--accent)] text-[#062118]'
                        : 'border-[var(--border-strong)]'
                    }`}
                  >
                    {item.included && <Check className="h-3 w-3 stroke-[3]" />}
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="tabular-nums text-[10px] font-bold text-[var(--text-muted)]">
                        #{idx + 1}
                      </span>
                      <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                        {item.title}
                      </p>
                      <span className="shrink-0 rounded-full bg-[var(--surface)] px-1.5 py-0.5 text-[9px] font-medium text-[var(--text-muted)]">
                        {SOURCE_LABELS[item.sourceTag]}
                      </span>
                      <span
                        className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-semibold ${
                          item.confidence === 'high'
                            ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                            : item.confidence === 'low'
                              ? 'bg-[var(--warn-soft)] text-[var(--warn)]'
                              : 'bg-[var(--surface)] text-[var(--text-muted)]'
                        }`}
                      >
                        {item.confidence === 'high'
                          ? 'High'
                          : item.confidence === 'low'
                            ? 'Check'
                            : 'Est.'}
                      </span>
                    </div>
                    <p className="tabular-nums mt-0.5 text-[11px] text-[var(--text-secondary)]">
                      {formatKcal(item.nutrients.calories)} kcal · P{' '}
                      {formatGrams(item.nutrients.protein_g)}g
                      {item.gramsEquiv ? ` · ~${Math.round(item.gramsEquiv)}g` : ''}
                      {item.autoOilTsp > 0 ? ` · ~${item.autoOilTsp} tsp oil` : ''}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  aria-label={`Remove ${item.title}`}
                  onClick={(e) => {
                    e.stopPropagation()
                    updateItem(item.id, (prev) => ({ ...prev, included: false }))
                  }}
                  className="p-1 text-[var(--text-muted)] hover:text-[var(--warn)]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>

              {/* Compact controls */}
              <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                <div className="inline-flex items-center rounded-lg border border-[var(--border)] bg-[var(--surface)]">
                  <button
                    type="button"
                    onClick={() =>
                      updateItem(item.id, (prev) =>
                        recomputeDraftItem(
                          {
                            ...prev,
                            quantity: Math.max(
                              prev.unit === 'g' || prev.unit === 'ml' ? 10 : 0.25,
                              prev.quantity -
                                (prev.unit === 'g' || prev.unit === 'ml' ? 25 : 0.5),
                            ),
                          },
                          customMeasures,
                          oilStyle,
                        ),
                      )
                    }
                    className="px-2 py-1 text-[var(--text-secondary)]"
                  >
                    <Minus className="h-3 w-3" />
                  </button>
                  <span className="tabular-nums px-1.5 text-xs font-semibold text-[var(--text-primary)]">
                    {item.quantity}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      updateItem(item.id, (prev) =>
                        recomputeDraftItem(
                          {
                            ...prev,
                            quantity:
                              prev.quantity +
                              (prev.unit === 'g' || prev.unit === 'ml' ? 25 : 0.5),
                          },
                          customMeasures,
                          oilStyle,
                        ),
                      )
                    }
                    className="px-2 py-1 text-[var(--text-secondary)]"
                  >
                    <Plus className="h-3 w-3" />
                  </button>
                </div>

                <select
                  value={item.unit}
                  onChange={(e) =>
                    updateItem(item.id, (prev) =>
                      recomputeDraftItem(
                        { ...prev, unit: e.target.value },
                        customMeasures,
                        oilStyle,
                      ),
                    )
                  }
                  className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-[11px] text-[var(--text-primary)]"
                >
                  {item.availableUnits.map((u) => (
                    <option key={u.label} value={u.label}>
                      {u.label}
                    </option>
                  ))}
                </select>

                <label className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-[10px] text-[var(--text-muted)]">
                  <input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    aria-label={`${item.title} grams`}
                    value={item.gramsEquiv ? Math.round(item.gramsEquiv) : ''}
                    onChange={(e) => {
                      const g = Number(e.target.value)
                      if (!Number.isFinite(g) || g <= 0) return
                      updateItem(item.id, (prev) =>
                        recomputeDraftItem(
                          {
                            ...prev,
                            unit: 'g',
                            quantity: Math.round(g),
                            availableUnits: prev.availableUnits.some((u) => u.label === 'g')
                              ? prev.availableUnits
                              : [...prev.availableUnits, { label: 'g', grams: 1 }],
                          },
                          customMeasures,
                          oilStyle,
                        ),
                      )
                    }}
                    className="tabular-nums w-11 bg-transparent text-right text-[11px] font-medium text-[var(--text-primary)] focus:outline-none"
                  />
                  <span>g</span>
                </label>
              </div>

              {/* 1-tap portion multiplier pills */}
              <div className="mt-2 flex flex-wrap items-center gap-1">
                {([0.5, 0.75, 1, 1.25, 1.5] as const).map((mult) => {
                  const base = basePortions[item.id] ?? { quantity: item.quantity, unit: item.unit }
                  const targetQty = Number(
                    (
                      base.unit === 'g' || base.unit === 'ml'
                        ? Math.round(base.quantity * mult)
                        : base.quantity * mult
                    ).toFixed(2),
                  )
                  const isActiveMult =
                    Math.abs(item.quantity - targetQty) < 0.05 && base.unit === item.unit
                  return (
                    <button
                      key={mult}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        const nextQty = Number(
                          (base.unit === 'g' || base.unit === 'ml'
                            ? Math.max(5, Math.round(base.quantity * mult))
                            : Math.max(0.1, base.quantity * mult)
                          ).toFixed(2),
                        )
                        updateItem(item.id, (prev) =>
                          recomputeDraftItem(
                            { ...prev, unit: base.unit, quantity: nextQty },
                            customMeasures,
                            oilStyle,
                          ),
                        )
                      }}
                      className={`tabular-nums rounded-full px-2 py-0.5 text-[10px] font-medium transition-colors ${
                        isActiveMult
                          ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                          : 'border border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {mult}×
                    </button>
                  )
                })}
                {item.oilTier !== 'none' && (
                  <button
                    type="button"
                    onClick={() => {
                      const nextOut = !item.isOutside
                      updateItem(item.id, (prev) =>
                        recomputeDraftItem(
                          { ...prev, isOutside: nextOut, oilOverrideTsp: null },
                          customMeasures,
                          oilStyle,
                        ),
                      )
                      void saveLearnedPreference(item.patternKey, {
                        matched_food_id: item.foodId,
                        preferred_title: item.title,
                        preferred_origin: nextOut ? 'outside' : 'home',
                      })
                    }}
                    className={`ml-auto rounded-full px-2.5 py-1 text-[10px] font-medium ${
                      item.isOutside
                        ? 'bg-[var(--warn-soft)] text-[var(--warn)]'
                        : 'border border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {item.isOutside ? 'Bahar ka' : 'Ghar ka'}
                  </button>
                )}
              </div>
            </div>
          )
        })}
      </div>

      {/* 1-Line Quick Patch Bar (local instant Hinglish parser + optional server fallback) */}
      <div className="space-y-1.5">
        <div className="flex gap-2">
          <input
            type="text"
            value={patchText}
            onChange={(e) => {
              setPatchText(e.target.value)
              setNeedsRemotePatch(false)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                handleLocalPatchSubmit()
              }
            }}
            placeholder='1 roti aur, bahar ka tha, tofu hai paneer nahi...'
            className="min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
          />
          <button
            type="button"
            onClick={handleLocalPatchSubmit}
            className="shrink-0 rounded-xl border border-[var(--border)] bg-[var(--surface-elevated)] px-3 py-2 text-xs font-medium text-[var(--text-primary)]"
          >
            Apply
          </button>
        </div>
        {patchFeedback && (
          <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
            <span>{patchFeedback}</span>
            {needsRemotePatch && (
              <button
                type="button"
                disabled={patchingRemote}
                onClick={() => {
                  void handleRemotePatch()
                }}
                className="inline-flex shrink-0 items-center gap-1 font-semibold text-[var(--accent-text)]"
              >
                <Sparkles className="h-3 w-3" />
                {patchingRemote ? 'Tweaking…' : 'Smart tweak'}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Slot selector + Total */}
      <div className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3.5 py-2.5">
        <select
          value={mealSlot}
          onChange={(e) => setMealSlot(e.target.value as MealSlot)}
          className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
        >
          {MEAL_SLOTS.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
        <div className="tabular-nums text-right">
          <p className="text-sm font-semibold text-[var(--text-primary)]">
            {formatKcal(totalKcal)} kcal
          </p>
          <p className="text-[10px] text-[var(--text-muted)]">
            {formatGrams(totalP)}g protein
          </p>
        </div>
      </div>

      {error && <p className="text-xs text-[var(--warn)]">{error}</p>}

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => {
            releaseScanImages(imagesRef.current)
            onRetake()
          }}
          className="rounded-xl border border-[var(--border)] px-3.5 py-3 text-xs font-medium text-[var(--text-secondary)]"
        >
          Retake
        </button>
        <button
          type="button"
          disabled={saving || draftItems.every((i) => !i.included)}
          onClick={() => {
            void handleLogPlate()
          }}
          className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-3 text-sm font-semibold text-[#062118] disabled:opacity-50"
        >
          {saving ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            `Log ${draftItems.filter((i) => i.included).length} items`
          )}
        </button>
      </div>
    </div>
  )
}
