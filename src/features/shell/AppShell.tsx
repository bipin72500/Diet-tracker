import { CalendarRange, Camera, Copy, Plus } from 'lucide-react'
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { BottomNav, type AppTab } from '../../components/BottomNav'
import { BottomSheet } from '../../components/BottomSheet'
import { OfflineBanner } from '../../components/OfflineBanner'
import { ProgressSkeleton, ScanSheetFallback } from '../../components/TabSkeleton'
import { UndoToast, type ToastState } from '../../components/UndoToast'
import {
  fetchAllUserScanMemory,
  fetchDefaultPlans,
  fetchFoods,
  fetchProfile,
  fetchRecentEntryFrequency,
  fetchRecipes,
  fetchTodayScanUsage,
  readGlobalFoodsCache,
  upsertDefaultPlanSlot,
} from '../../lib/data'
import { getLocalDateKey } from '../../lib/date'
import { extractCustomMeasures } from '../../lib/foodUnits'
import { releaseScanImages, type PreparedScanImage } from '../../lib/imagePrep'
import { generateId, getActiveMealSlotForHour, getMealSlotLabel } from '../../lib/meals'
import type {
  DayType,
  DefaultPlanItem,
  DietDefaultPlan,
  DietFood,
  DietProfile,
  DietRecipe,
  DietScanMemory,
  MealSlot,
} from '../../types/database'
import type { ScanResultPayload } from '../../types/scan'
import type { AllowedSession } from '../auth/AuthGate'
import { CustomFoodSheet } from '../foods/CustomFoodSheet'
import { FoodLibrarySheet } from '../foods/FoodLibrarySheet'
import { FoodPickerSheet, type FoodPickResult } from '../foods/FoodPickerSheet'
import { RecipeBuilderSheet } from '../foods/RecipeBuilderSheet'
import { SmartDefaultsSheet } from '../foods/SmartDefaultsSheet'
import { DataBackupSheet } from '../profile/DataBackupSheet'
import { DefaultPlanSheet } from '../profile/DefaultPlanSheet'
import { ProfileEditorSheet } from '../profile/ProfileEditorSheet'
import { ResetDataSheet } from '../profile/ResetDataSheet'
import { ProfileTab } from './ProfileTab'
import { TodayTab, type TodayTabHandle } from './TodayTab'

const ProgressTab = lazy(() =>
  import('./ProgressTab').then((m) => ({ default: m.ProgressTab })),
)
const ScanCaptureSheet = lazy(() =>
  import('../scan/ScanCaptureSheet').then((m) => ({ default: m.ScanCaptureSheet })),
)
const ScanReviewSheet = lazy(() =>
  import('../scan/ScanReviewSheet').then((m) => ({ default: m.ScanReviewSheet })),
)

interface AppShellProps {
  session: AllowedSession
}

export function AppShell({ session }: AppShellProps) {
  const userId = session.user.id
  const [activeTab, setActiveTab] = useState<AppTab>('today')
  const [selectedDate, setSelectedDate] = useState<string>(() => getLocalDateKey())

  const [profile, setProfile] = useState<DietProfile | null>(null)
  const [defaultPlans, setDefaultPlans] = useState<DietDefaultPlan[]>([])
  const [plansLoaded, setPlansLoaded] = useState(false)

  // Session-cached food engine state (Layer 1 — ~0ms initial hydration from 12h global cache)
  const [foods, setFoods] = useState<DietFood[]>(() => readGlobalFoodsCache().foods)
  const [recipes, setRecipes] = useState<DietRecipe[]>([])
  const [recentFreq, setRecentFreq] = useState<Record<string, number>>({})

  // Phase 5 Smart Photo Scan state (RAM-only images cleared on exit)
  const [scanMemory, setScanMemory] = useState<DietScanMemory[]>([])
  const [scansUsedToday, setScansUsedToday] = useState(0)
  const [scanCaptureOpen, setScanCaptureOpen] = useState(false)
  const [scanReviewOpen, setScanReviewOpen] = useState(false)
  const [scanResult, setScanResult] = useState<ScanResultPayload | null>(null)
  const [scanImages, setScanImages] = useState<PreparedScanImage[]>([])

  const [quickSheetOpen, setQuickSheetOpen] = useState(false)
  const [profileSheetOpen, setProfileSheetOpen] = useState(false)
  const [planSheetOpen, setPlanSheetOpen] = useState(false)
  const [librarySheetOpen, setLibrarySheetOpen] = useState(false)
  const [smartDefaultsOpen, setSmartDefaultsOpen] = useState(false)
  const [backupSheetOpen, setBackupSheetOpen] = useState(false)
  const [resetSheetOpen, setResetSheetOpen] = useState(false)

  // Custom Food / Recipe Builder sheets (shared across Picker + Library)
  const [customFoodOpen, setCustomFoodOpen] = useState(false)
  const [customFoodSeedName, setCustomFoodSeedName] = useState('')
  const [editingFood, setEditingFood] = useState<DietFood | null>(null)

  const [recipeBuilderOpen, setRecipeBuilderOpen] = useState(false)
  const [editingRecipe, setEditingRecipe] = useState<DietRecipe | null>(null)

  // Plan-mode Food Picker target (opened from DefaultPlanSheet)
  const [planPickTarget, setPlanPickTarget] = useState<{
    planType: DayType
    slot: MealSlot
  } | null>(null)

  const [toast, setToast] = useState<ToastState | null>(null)
  const toastTimerRef = useRef<number | null>(null)
  const todayRef = useRef<TodayTabHandle | null>(null)

  const customMeasures = useMemo(() => extractCustomMeasures(profile), [profile])

  const showToast = useCallback((next: ToastState) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current)
    }
    setToast(next)
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null)
      toastTimerRef.current = null
    }, 4000)
  }, [])

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current)
      toastTimerRef.current = null
    }
    setToast(null)
  }, [])

  useEffect(() => {
    let active = true
    const todayKey = getLocalDateKey()
    Promise.all([
      fetchProfile(userId),
      fetchDefaultPlans(userId),
      fetchFoods(userId),
      fetchRecipes(userId),
      fetchRecentEntryFrequency(userId),
      fetchAllUserScanMemory(userId),
      fetchTodayScanUsage(userId, todayKey),
    ])
      .then(
        ([
          loadedProfile,
          loadedPlans,
          loadedFoods,
          loadedRecipes,
          loadedFreq,
          loadedMemory,
          loadedUsage,
        ]) => {
          if (!active) return
          setProfile(loadedProfile)
          setDefaultPlans(loadedPlans)
          setFoods(loadedFoods)
          setRecipes(loadedRecipes)
          setRecentFreq(loadedFreq)
          setScanMemory(loadedMemory)
          setScansUsedToday(loadedUsage)
        },
      )
      .catch(() => {
        // Individual views display retryable states as needed.
      })
      .finally(() => {
        if (active) setPlansLoaded(true)
      })

    return () => {
      active = false
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current)
      }
    }
  }, [userId])

  const handlePlanUpdated = useCallback((updated: DietDefaultPlan) => {
    setDefaultPlans((prev) => {
      const idx = prev.findIndex(
        (p) =>
          p.plan_type === updated.plan_type && p.meal_slot === updated.meal_slot,
      )
      if (idx === -1) return [...prev, updated]
      const copy = [...prev]
      copy[idx] = updated
      return copy
    })
  }, [])

  const handleFoodSaved = useCallback((saved: DietFood) => {
    setFoods((prev) => {
      const idx = prev.findIndex((f) => f.id === saved.id)
      if (idx === -1) return [...prev, saved]
      const copy = [...prev]
      copy[idx] = saved
      return copy
    })
  }, [])

  const handleFoodDeleted = useCallback((foodId: string) => {
    setFoods((prev) => prev.filter((f) => f.id !== foodId))
    showToast({ id: generateId(), message: 'Custom food removed' })
  }, [showToast])

  const handleRecipeSaved = useCallback((saved: DietRecipe) => {
    setRecipes((prev) => {
      const idx = prev.findIndex((r) => r.id === saved.id)
      if (idx === -1) return [...prev, saved]
      const copy = [...prev]
      copy[idx] = saved
      return copy
    })
  }, [])

  const handleRecipeDeleted = useCallback((recipeId: string) => {
    setRecipes((prev) => prev.filter((r) => r.id !== recipeId))
    showToast({ id: generateId(), message: 'Recipe deleted' })
  }, [showToast])

  const handleEntryLoggedTitle = useCallback((title: string) => {
    const key = title.toLowerCase().trim()
    if (!key) return
    setRecentFreq((prev) => ({ ...prev, [key]: (prev[key] ?? 0) + 1 }))
  }, [])

  const handlePlanFoodPicked = async (result: FoodPickResult) => {
    if (!planPickTarget) return
    const { planType, slot } = planPickTarget
    const existingItems =
      defaultPlans.find((p) => p.plan_type === planType && p.meal_slot === slot)
        ?.items ?? []

    const newItem: DefaultPlanItem = {
      id: generateId(),
      title: result.title,
      quantity: result.quantity,
      unit: result.unit,
      is_outside: result.isOutside,
      nutrients: result.nutrients,
      food_id: result.foodId,
      recipe_id: result.recipeId,
      grams_equiv: result.gramsEquiv,
      auto_oil_tsp: result.autoOilTsp,
      source_tag: result.sourceTag,
    }

    const updated = await upsertDefaultPlanSlot({
      userId,
      planType,
      mealSlot: slot,
      items: [...existingItems, newItem],
    })
    handlePlanUpdated(updated)
    showToast({
      id: generateId(),
      message: `Added to ${planType} ${getMealSlotLabel(slot)}`,
    })
  }

  const handleSwitchTab = async (nextTab: AppTab) => {
    if (activeTab === 'today' && nextTab !== 'today') {
      await todayRef.current?.flushPendingSave()
    }
    setActiveTab(nextTab)
  }

  return (
    <div className="theme-transition min-h-dvh bg-[var(--bg)]">
      {/* Centered mobile-first frame */}
      <div className="mx-auto flex min-h-dvh w-full max-w-[460px] flex-col px-4 pb-32 pt-safe">
        <main className="flex-1">
          <OfflineBanner />
          {activeTab === 'today' && (
            <TodayTab
              ref={todayRef}
              userId={userId}
              selectedDate={selectedDate}
              onSelectDate={setSelectedDate}
              profile={profile}
              defaultPlans={defaultPlans}
              plansLoaded={plansLoaded}
              foods={foods}
              recipes={recipes}
              recentFreq={recentFreq}
              onFoodCached={handleFoodSaved}
              onEntryLoggedTitle={handleEntryLoggedTitle}
              onOpenCustomFood={(initialName) => {
                setEditingFood(null)
                setCustomFoodSeedName(initialName)
                setCustomFoodOpen(true)
              }}
              onOpenRecipeBuilder={() => {
                setEditingRecipe(null)
                setRecipeBuilderOpen(true)
              }}
              onRecipeSaved={handleRecipeSaved}
              onOpenScan={() => setScanCaptureOpen(true)}
              onPlanUpdated={handlePlanUpdated}
              onOpenProfileEditor={() => setProfileSheetOpen(true)}
              onShowToast={showToast}
            />
          )}

          {activeTab === 'progress' && (
            <Suspense fallback={<ProgressSkeleton />}>
              <ProgressTab
                userId={userId}
                profile={profile}
                onProfileUpdated={setProfile}
                onOpenDateInToday={(dateKey) => {
                  setSelectedDate(dateKey)
                  setActiveTab('today')
                }}
                onShowToast={showToast}
              />
            </Suspense>
          )}

          {activeTab === 'profile' && (
            <ProfileTab
              email={session.user.email ?? session.allowEntry.email}
              allowEntry={session.allowEntry}
              profile={profile}
              defaultPlans={defaultPlans}
              foods={foods}
              recipes={recipes}
              onOpenProfileEditor={() => setProfileSheetOpen(true)}
              onOpenDefaultPlan={() => setPlanSheetOpen(true)}
              onOpenFoodLibrary={() => setLibrarySheetOpen(true)}
              onOpenSmartDefaults={() => setSmartDefaultsOpen(true)}
              onOpenBackup={() => setBackupSheetOpen(true)}
              onOpenReset={() => setResetSheetOpen(true)}
              onSignOut={() => {
                void session.signOut()
              }}
            />
          )}
        </main>
      </div>

      <UndoToast toast={toast} onDismiss={dismissToast} />

      <BottomNav
        activeTab={activeTab}
        onSelectTab={(tab) => {
          void handleSwitchTab(tab)
        }}
        onOpenQuickAdd={() => setQuickSheetOpen(true)}
      />

      {/* Quick Actions BottomSheet wired to floating + button */}
      <BottomSheet
        open={quickSheetOpen}
        onClose={() => setQuickSheetOpen(false)}
        title="Quick log"
        subtitle={`Selected day: ${selectedDate}`}
      >
        <div className="space-y-2.5">
          <button
            type="button"
            onClick={() => {
              setQuickSheetOpen(false)
              setActiveTab('today')
              window.setTimeout(() => todayRef.current?.openAddSheet(), 50)
            }}
            className="theme-transition flex w-full items-center gap-3.5 rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)] p-4 text-left hover:border-[var(--border-strong)] active:scale-[0.99]"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent-text)]">
              <Plus className="h-4.5 w-4.5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                Add Food
              </p>
              <p className="text-xs text-[var(--text-secondary)]">
                Search Indian DB, recipes, or online
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              setQuickSheetOpen(false)
              setScanCaptureOpen(true)
            }}
            className="theme-transition flex w-full items-center gap-3.5 rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)] p-4 text-left hover:border-[var(--border-strong)] active:scale-[0.99]"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent-text)]">
              <Camera className="h-4.5 w-4.5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                Scan Photo
              </p>
              <p className="text-xs text-[var(--text-secondary)]">
                Plate, label, scale or diet chart · RAM-only
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              setQuickSheetOpen(false)
              setActiveTab('today')
              window.setTimeout(() => todayRef.current?.copyYesterdayAll(), 50)
            }}
            className="theme-transition flex w-full items-center gap-3.5 rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)] p-4 text-left hover:border-[var(--border-strong)] active:scale-[0.99]"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--surface-elevated)] text-[var(--text-primary)]">
              <Copy className="h-4.5 w-4.5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                Copy Yesterday&apos;s Meals
              </p>
              <p className="text-xs text-[var(--text-secondary)]">
                Imports items as Planned with fresh IDs
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              setQuickSheetOpen(false)
              setPlanSheetOpen(true)
            }}
            className="theme-transition flex w-full items-center gap-3.5 rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)] p-4 text-left hover:border-[var(--border-strong)] active:scale-[0.99]"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--surface-elevated)] text-[var(--text-primary)]">
              <CalendarRange className="h-4.5 w-4.5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                Edit Default Plan
              </p>
              <p className="text-xs text-[var(--text-secondary)]">
                Configure Workout &amp; Rest meal blueprints
              </p>
            </div>
          </button>
        </div>
      </BottomSheet>

      <ProfileEditorSheet
        open={profileSheetOpen}
        onClose={() => setProfileSheetOpen(false)}
        userId={userId}
        profile={profile}
        onSaved={(saved) => {
          setProfile(saved)
          showToast({ id: generateId(), message: 'Profile & targets saved' })
        }}
      />

      <DefaultPlanSheet
        open={planSheetOpen}
        onClose={() => setPlanSheetOpen(false)}
        userId={userId}
        plans={defaultPlans}
        onPlanUpdated={handlePlanUpdated}
        onPickFoodForSlot={(planType, slot) => {
          setPlanPickTarget({ planType, slot })
        }}
      />

      {/* Unified Food Picker in plan mode when opened from DefaultPlanSheet */}
      <FoodPickerSheet
        open={planPickTarget !== null}
        mode="plan"
        userId={userId}
        initialSlot={planPickTarget?.slot ?? 'breakfast'}
        subtitle={
          planPickTarget
            ? `${planPickTarget.planType === 'workout' ? 'Workout' : 'Rest'} · ${getMealSlotLabel(planPickTarget.slot)}`
            : undefined
        }
        foods={foods}
        recipes={recipes}
        recentFreq={recentFreq}
        customMeasures={customMeasures}
        oilStyle={profile?.oil_style ?? 'normal'}
        onClose={() => setPlanPickTarget(null)}
        onPick={handlePlanFoodPicked}
        onFoodCached={handleFoodSaved}
        onOpenCustomFood={(initialName) => {
          setEditingFood(null)
          setCustomFoodSeedName(initialName)
          setCustomFoodOpen(true)
        }}
        onOpenRecipeBuilder={() => {
          setEditingRecipe(null)
          setRecipeBuilderOpen(true)
        }}
      />

      <FoodLibrarySheet
        open={librarySheetOpen}
        userId={userId}
        foods={foods}
        recipes={recipes}
        onClose={() => setLibrarySheetOpen(false)}
        onAddCustomFood={() => {
          setEditingFood(null)
          setCustomFoodSeedName('')
          setCustomFoodOpen(true)
        }}
        onEditCustomFood={(food) => {
          setEditingFood(food)
          setCustomFoodOpen(true)
        }}
        onFoodDeleted={handleFoodDeleted}
        onAddRecipe={() => {
          setEditingRecipe(null)
          setRecipeBuilderOpen(true)
        }}
        onEditRecipe={(recipe) => {
          setEditingRecipe(recipe)
          setRecipeBuilderOpen(true)
        }}
      />

      <SmartDefaultsSheet
        open={smartDefaultsOpen}
        userId={userId}
        profile={profile}
        scanMemory={scanMemory}
        onMemoryDeleted={(memoryId) => {
          setScanMemory((prev) => prev.filter((m) => m.id !== memoryId))
          showToast({ id: generateId(), message: 'Scan preference removed' })
        }}
        onClose={() => setSmartDefaultsOpen(false)}
        onSaved={(saved) => {
          setProfile(saved)
          showToast({ id: generateId(), message: 'Smart defaults saved' })
        }}
      />

      <CustomFoodSheet
        open={customFoodOpen}
        userId={userId}
        initialName={customFoodSeedName}
        editingFood={editingFood}
        existingFoods={foods}
        onClose={() => {
          setCustomFoodOpen(false)
          setEditingFood(null)
        }}
        onSaved={(saved) => {
          handleFoodSaved(saved)
          showToast({
            id: generateId(),
            message: editingFood ? `Updated "${saved.name}"` : `Saved "${saved.name}"`,
          })
        }}
      />

      <RecipeBuilderSheet
        open={recipeBuilderOpen}
        userId={userId}
        foods={foods}
        customMeasures={customMeasures}
        editingRecipe={editingRecipe}
        onClose={() => {
          setRecipeBuilderOpen(false)
          setEditingRecipe(null)
        }}
        onSaved={(saved) => {
          handleRecipeSaved(saved)
          showToast({
            id: generateId(),
            message: editingRecipe
              ? `Updated "${saved.title}"`
              : `Saved recipe "${saved.title}"`,
          })
        }}
        onDeleted={handleRecipeDeleted}
      />

      <DataBackupSheet
        open={backupSheetOpen}
        userId={userId}
        profile={profile}
        onClose={() => setBackupSheetOpen(false)}
        onExported={(message) => {
          showToast({ id: generateId(), message })
        }}
      />

      <ResetDataSheet
        open={resetSheetOpen}
        userId={userId}
        onClose={() => setResetSheetOpen(false)}
        onResetComplete={(includedProfile) => {
          setDefaultPlans([])
          setRecipes([])
          setFoods((prev) => prev.filter((f) => f.user_id === null))
          setRecentFreq({})
          setScanMemory([])
          if (includedProfile) setProfile(null)
          setSelectedDate(getLocalDateKey())
          setActiveTab('today')
          showToast({
            id: generateId(),
            message: 'Account data reset cleanly',
          })
        }}
      />

      {scanCaptureOpen && (
        <Suspense fallback={<ScanSheetFallback />}>
          <ScanCaptureSheet
            open={scanCaptureOpen}
            userId={userId}
            selectedDate={selectedDate}
            oilStyle={profile?.oil_style ?? 'normal'}
            customMeasures={customMeasures}
            memory={scanMemory}
            scansUsedToday={scansUsedToday}
            dailyLimit={session.allowEntry.daily_scan_limit ?? 10}
            onClose={() => setScanCaptureOpen(false)}
            onOpenManualSearch={() => {
              setScanCaptureOpen(false)
              setActiveTab('today')
              window.setTimeout(() => todayRef.current?.openAddSheet(), 50)
            }}
            onQuotaUpdated={setScansUsedToday}
            onScanSuccess={({ result, images, quota }) => {
              setScansUsedToday(quota.count)
              setScanResult(result)
              setScanImages(images)
              setScanCaptureOpen(false)
              setScanReviewOpen(true)
            }}
          />
        </Suspense>
      )}

      {scanReviewOpen && (
        <Suspense fallback={<ScanSheetFallback />}>
          <ScanReviewSheet
            open={scanReviewOpen}
            userId={userId}
            selectedDate={selectedDate}
            defaultMealSlot={getActiveMealSlotForHour()}
            result={scanResult}
            images={scanImages}
            foods={foods}
            recipes={recipes}
            memory={scanMemory}
            defaultPlans={defaultPlans}
            customMeasures={customMeasures}
            oilStyle={profile?.oil_style ?? 'normal'}
            onClose={() => {
              releaseScanImages(scanImages)
              setScanReviewOpen(false)
              setScanImages([])
              setScanResult(null)
            }}
            onRetake={() => {
              releaseScanImages(scanImages)
              setScanReviewOpen(false)
              setScanImages([])
              setScanResult(null)
              setScanCaptureOpen(true)
            }}
            onLogged={(count) => {
              releaseScanImages(scanImages)
              setScanReviewOpen(false)
              setScanImages([])
              setScanResult(null)
              setActiveTab('today')
              window.setTimeout(() => todayRef.current?.reloadCurrentDate(), 40)
              showToast({
                id: generateId(),
                message: `Logged ${count} item${count === 1 ? '' : 's'} · Photo cleared`,
              })
            }}
            onFoodSaved={handleFoodSaved}
            onPlanUpdated={handlePlanUpdated}
            onMemorySaved={(row) => {
              setScanMemory((prev) => {
                const idx = prev.findIndex((m) => m.id === row.id || m.pattern_key === row.pattern_key)
                if (idx === -1) return [row, ...prev]
                const copy = [...prev]
                copy[idx] = row
                return copy
              })
            }}
            onToast={(message) => {
              showToast({ id: generateId(), message })
            }}
          />
        </Suspense>
      )}
    </div>
  )
}
