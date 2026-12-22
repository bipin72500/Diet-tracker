import {
  BookOpen,
  CalendarRange,
  ChevronRight,
  Download,
  LogOut,
  Pill,
  Scale,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react'
import { ThemeToggle } from '../../components/ThemeToggle'
import { extractSupplements } from '../../lib/data'
import { formatKcal } from '../../lib/nutrition'
import { GOAL_OPTIONS, normalizeOilStyle, OIL_STYLE_OPTIONS } from '../../lib/targets'
import type {
  DietAllowedUser,
  DietDefaultPlan,
  DietFood,
  DietProfile,
  DietRecipe,
} from '../../types/database'

interface ProfileTabProps {
  email: string
  allowEntry: DietAllowedUser
  profile: DietProfile | null
  defaultPlans: DietDefaultPlan[]
  foods: DietFood[]
  recipes: DietRecipe[]
  onOpenProfileEditor: () => void
  onOpenDefaultPlan: () => void
  onOpenFoodLibrary: () => void
  onOpenSmartDefaults: () => void
  onOpenBackup: () => void
  onOpenReset: () => void
  onSignOut: () => void
}

export function ProfileTab({
  email,
  allowEntry,
  profile,
  defaultPlans,
  foods,
  recipes,
  onOpenProfileEditor,
  onOpenDefaultPlan,
  onOpenFoodLibrary,
  onOpenSmartDefaults,
  onOpenBackup,
  onOpenReset,
  onSignOut,
}: ProfileTabProps) {
  const customFoodCount = foods.filter((f) => f.user_id !== null).length
  const supplements = extractSupplements(profile)
  const oilLabel =
    OIL_STYLE_OPTIONS.find((o) => o.value === normalizeOilStyle(profile?.oil_style))
      ?.label ?? 'Normal'
  const goalLabel =
    GOAL_OPTIONS.find((g) => g.value === profile?.goal)?.label ?? 'Not set'

  const workoutCount = defaultPlans
    .filter((p) => p.plan_type === 'workout')
    .reduce((sum, p) => sum + p.items.length, 0)
  const restCount = defaultPlans
    .filter((p) => p.plan_type === 'rest')
    .reduce((sum, p) => sum + p.items.length, 0)

  return (
    <div className="space-y-4 pt-1">
      <header>
        <h1 className="text-[17px] font-semibold tracking-tight text-[var(--text-primary)]">
          Profile
        </h1>
        <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
          Targets, meal plan, and preferences
        </p>
      </header>

      {/* Personal stats & targets */}
      <section className="theme-transition rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent-text)]">
              <SlidersHorizontal className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Stats &amp; Targets
              </h2>
              <p className="text-[11px] text-[var(--text-secondary)]">
                {profile
                  ? `${goalLabel} · ${oilLabel}${profile.manual_override ? ' · Custom' : ''}`
                  : 'Generate Workout & Rest targets'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenProfileEditor}
            className="theme-transition rounded-xl border border-[var(--border)] bg-[var(--surface-elevated)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] active:scale-95"
          >
            {profile ? 'Edit' : 'Set up'}
          </button>
        </div>

        {profile ? (
          <>
            <div className="tabular-nums mt-4 grid grid-cols-3 gap-2 rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)] p-3 text-center">
              <div>
                <p className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                  Age
                </p>
                <p className="mt-0.5 text-sm font-semibold text-[var(--text-primary)]">
                  {profile.age ?? '—'}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                  Height
                </p>
                <p className="mt-0.5 text-sm font-semibold text-[var(--text-primary)]">
                  {profile.height_cm ? `${profile.height_cm} cm` : '—'}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                  Weight
                </p>
                <p className="mt-0.5 text-sm font-semibold text-[var(--text-primary)]">
                  {profile.weight_kg ? `${profile.weight_kg} kg` : '—'}
                </p>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2.5">
              <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)] p-3">
                <p className="text-[11px] font-medium text-[var(--text-secondary)]">
                  Workout day
                </p>
                <p className="tabular-nums mt-0.5 text-base font-semibold text-[var(--text-primary)]">
                  {formatKcal(profile.workout_targets?.calories)}{' '}
                  <span className="text-[11px] font-normal text-[var(--text-muted)]">
                    kcal
                  </span>
                </p>
                <p className="tabular-nums mt-1 text-[10px] text-[var(--text-muted)]">
                  P {profile.workout_targets?.protein_g ?? 0}g · C{' '}
                  {profile.workout_targets?.carbs_g ?? 0}g · F{' '}
                  {profile.workout_targets?.fat_g ?? 0}g
                </p>
              </div>
              <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)] p-3">
                <p className="text-[11px] font-medium text-[var(--text-secondary)]">
                  Rest day
                </p>
                <p className="tabular-nums mt-0.5 text-base font-semibold text-[var(--text-primary)]">
                  {formatKcal(profile.rest_targets?.calories)}{' '}
                  <span className="text-[11px] font-normal text-[var(--text-muted)]">
                    kcal
                  </span>
                </p>
                <p className="tabular-nums mt-1 text-[10px] text-[var(--text-muted)]">
                  P {profile.rest_targets?.protein_g ?? 0}g · C{' '}
                  {profile.rest_targets?.carbs_g ?? 0}g · F{' '}
                  {profile.rest_targets?.fat_g ?? 0}g
                </p>
              </div>
            </div>
          </>
        ) : (
          <p className="mt-3 text-xs leading-relaxed text-[var(--text-secondary)]">
            Add your age, height, weight, and goal to calculate calm daily calorie,
            macro, fiber, and water targets.
          </p>
        )}
      </section>

      {/* Default meal plan & supplements grouped card */}
      <section className="theme-transition divide-y divide-[var(--border)] rounded-3xl border border-[var(--border)] bg-[var(--surface)]">
        <button
          type="button"
          onClick={onOpenDefaultPlan}
          className="flex w-full items-center justify-between gap-3 p-4 text-left transition-colors hover:bg-[var(--surface-subtle)] rounded-t-3xl"
        >
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--surface-elevated)] text-[var(--text-secondary)]">
              <CalendarRange className="h-4 w-4" />
            </span>
            <div>
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                Default Meal Plan
              </p>
              <p className="tabular-nums text-[11px] text-[var(--text-secondary)]">
                Workout: {workoutCount} items · Rest: {restCount} items
              </p>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 text-[var(--text-muted)]" />
        </button>

        <button
          type="button"
          onClick={onOpenFoodLibrary}
          className="flex w-full items-center justify-between gap-3 p-4 text-left transition-colors hover:bg-[var(--surface-subtle)]"
        >
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--surface-elevated)] text-[var(--text-secondary)]">
              <BookOpen className="h-4 w-4" />
            </span>
            <div>
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                Food Library &amp; Recipes
              </p>
              <p className="tabular-nums text-[11px] text-[var(--text-secondary)]">
                {recipes.length} recipes · {customFoodCount} custom foods
              </p>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 text-[var(--text-muted)]" />
        </button>

        <button
          type="button"
          onClick={onOpenSmartDefaults}
          className="flex w-full items-center justify-between gap-3 p-4 text-left transition-colors hover:bg-[var(--surface-subtle)]"
        >
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--surface-elevated)] text-[var(--text-secondary)]">
              <Scale className="h-4 w-4" />
            </span>
            <div>
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                Smart Defaults
              </p>
              <p className="text-[11px] text-[var(--text-secondary)]">
                Katori/bowl sizes &amp; oil style ({oilLabel})
              </p>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 text-[var(--text-muted)]" />
        </button>

        <button
          type="button"
          onClick={onOpenProfileEditor}
          className="flex w-full items-center justify-between gap-3 p-4 text-left transition-colors hover:bg-[var(--surface-subtle)] rounded-b-3xl"
        >
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--surface-elevated)] text-[var(--text-secondary)]">
              <Pill className="h-4 w-4" />
            </span>
            <div>
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                Daily Supplements
              </p>
              <p className="text-[11px] text-[var(--text-secondary)]">
                {supplements.length > 0
                  ? supplements.map((s) => s.label).join(', ')
                  : 'None configured (hidden on Today)'}
              </p>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 text-[var(--text-muted)]" />
        </button>
      </section>

      {/* Data & Backup card */}
      <section className="theme-transition divide-y divide-[var(--border)] rounded-3xl border border-[var(--border)] bg-[var(--surface)]">
        <button
          type="button"
          onClick={onOpenBackup}
          className="flex w-full items-center justify-between gap-3 rounded-t-3xl p-4 text-left transition-colors hover:bg-[var(--surface-subtle)]"
        >
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--surface-elevated)] text-[var(--text-secondary)]">
              <Download className="h-4 w-4" />
            </span>
            <div>
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                Export CSV &amp; JSON Backup
              </p>
              <p className="text-[11px] text-[var(--text-secondary)]">
                Paginated full ownership export
              </p>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 text-[var(--text-muted)]" />
        </button>

        <button
          type="button"
          onClick={onOpenReset}
          className="flex w-full items-center justify-between gap-3 rounded-b-3xl p-4 text-left transition-colors hover:bg-[var(--warn-soft)]/50"
        >
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--warn-soft)] text-[var(--warn)]">
              <Trash2 className="h-4 w-4" />
            </span>
            <div>
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                Reset account data
              </p>
              <p className="text-[11px] text-[var(--text-secondary)]">
                Protected by DELETE confirmation
              </p>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 text-[var(--text-muted)]" />
        </button>
      </section>

      {/* Appearance card */}
      <section className="theme-transition flex items-center justify-between gap-4 rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <div>
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Appearance
          </h2>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            Matte dark or warm light
          </p>
        </div>
        <ThemeToggle />
      </section>

      {/* Account card */}
      <section className="theme-transition rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
              Signed in as
            </p>
            <p className="mt-0.5 truncate text-sm font-semibold text-[var(--text-primary)]">
              {email}
            </p>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--accent-soft)] px-2.5 py-1 text-[11px] font-medium text-[var(--accent-text)]">
            <ShieldCheck className="h-3.5 w-3.5" />
            {allowEntry.role}
          </span>
        </div>

        <div className="mt-3 flex items-center justify-between border-t border-[var(--border)] pt-3 text-xs">
          <span className="text-[var(--text-secondary)]">Daily photo scan limit</span>
          <span className="tabular-nums font-medium text-[var(--text-primary)]">
            {allowEntry.daily_scan_limit} / day
          </span>
        </div>
      </section>

      {/* Sign out */}
      <button
        type="button"
        onClick={onSignOut}
        className="theme-transition flex w-full items-center justify-center gap-2 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-sm font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] active:scale-[0.99]"
      >
        <LogOut className="h-4 w-4" />
        Sign out
      </button>
    </div>
  )
}
