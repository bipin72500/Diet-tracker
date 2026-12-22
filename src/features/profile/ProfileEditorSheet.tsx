import { ChevronDown, ChevronUp, Loader2, Plus, RefreshCw, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { BottomSheet } from '../../components/BottomSheet'
import { extractSupplements, upsertProfile } from '../../lib/data'
import { generateId } from '../../lib/meals'
import { formatKcal, safeNum } from '../../lib/nutrition'
import {
  ACTIVITY_OPTIONS,
  calculateTargets,
  GOAL_OPTIONS,
  normalizeActivityLevel,
  normalizeGoal,
  normalizeOilStyle,
  normalizeSex,
  OIL_STYLE_OPTIONS,
} from '../../lib/targets'
import type {
  ActivityLevel,
  DietProfile,
  Goal,
  MacroTargets,
  OilStyle,
  Sex,
  SupplementConfig,
} from '../../types/database'

interface ProfileEditorSheetProps {
  open: boolean
  onClose: () => void
  userId: string
  profile: DietProfile | null
  onSaved: (next: DietProfile) => void
}

const SUPPLEMENT_PRESETS = ['Whey', 'Creatine', 'Multivitamin', 'Omega-3', 'Vitamin D']

function toTargetDraft(targets: MacroTargets | null, fallback: MacroTargets): MacroTargets {
  if (!targets) return { ...fallback }
  return {
    calories: safeNum(targets.calories) || fallback.calories,
    protein_g: safeNum(targets.protein_g) || fallback.protein_g,
    carbs_g: safeNum(targets.carbs_g) || fallback.carbs_g,
    fat_g: safeNum(targets.fat_g) || fallback.fat_g,
    fiber_g: safeNum(targets.fiber_g) || fallback.fiber_g,
    water_ml: safeNum(targets.water_ml) || fallback.water_ml,
  }
}

export function ProfileEditorSheet({
  open,
  onClose,
  userId,
  profile,
  onSaved,
}: ProfileEditorSheetProps) {
  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={profile ? 'Edit stats & targets' : 'Set up your targets'}
      subtitle="Estimated starting points using Mifflin-St Jeor"
    >
      {open && (
        <ProfileEditorForm
          key={profile?.updated_at ?? 'new-profile'}
          userId={userId}
          profile={profile}
          onClose={onClose}
          onSaved={onSaved}
        />
      )}
    </BottomSheet>
  )
}

function ProfileEditorForm({
  userId,
  profile,
  onClose,
  onSaved,
}: {
  userId: string
  profile: DietProfile | null
  onClose: () => void
  onSaved: (next: DietProfile) => void
}) {
  const [age, setAge] = useState(profile?.age ? String(profile.age) : '24')
  const [heightCm, setHeightCm] = useState(
    profile?.height_cm ? String(profile.height_cm) : '172',
  )
  const [weightKg, setWeightKg] = useState(
    profile?.weight_kg ? String(profile.weight_kg) : '70',
  )
  const [sex, setSex] = useState<Sex>(() => normalizeSex(profile?.sex))
  const [activityLevel, setActivityLevel] = useState<ActivityLevel>(() =>
    normalizeActivityLevel(profile?.activity_level),
  )
  const [gymDays, setGymDays] = useState(
    profile?.gym_days_per_week !== null && profile?.gym_days_per_week !== undefined
      ? String(profile.gym_days_per_week)
      : '4',
  )
  const [goal, setGoal] = useState<Goal>(() => normalizeGoal(profile?.goal))
  const [oilStyle, setOilStyle] = useState<OilStyle>(() =>
    normalizeOilStyle(profile?.oil_style),
  )
  const [manualOverride, setManualOverride] = useState(
    Boolean(profile?.manual_override),
  )
  const [overrideExpanded, setOverrideExpanded] = useState(
    Boolean(profile?.manual_override),
  )

  const autoCalc = useMemo(
    () =>
      calculateTargets({
        age: Number(age) || 24,
        height_cm: Number(heightCm) || 172,
        weight_kg: Number(weightKg) || 70,
        sex,
        activity_level: activityLevel,
        gym_days_per_week: Number(gymDays) || 0,
        goal,
        oil_style: oilStyle,
      }),
    [age, heightCm, weightKg, sex, activityLevel, gymDays, goal, oilStyle],
  )

  const [workoutDraft, setWorkoutDraft] = useState<MacroTargets>(() =>
    toTargetDraft(profile?.workout_targets ?? null, autoCalc.workout),
  )
  const [restDraft, setRestDraft] = useState<MacroTargets>(() =>
    toTargetDraft(profile?.rest_targets ?? null, autoCalc.rest),
  )

  const [supplements, setSupplements] = useState<SupplementConfig[]>(() =>
    extractSupplements(profile),
  )
  const [newSuppLabel, setNewSuppLabel] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const effectiveWorkout = manualOverride ? workoutDraft : autoCalc.workout
  const effectiveRest = manualOverride ? restDraft : autoCalc.rest

  const handleRecalculate = () => {
    setManualOverride(false)
    setWorkoutDraft({ ...autoCalc.workout })
    setRestDraft({ ...autoCalc.rest })
  }

  const addSupplement = (rawLabel: string) => {
    const label = rawLabel.trim()
    if (!label) return
    const exists = supplements.some(
      (item) => item.label.toLowerCase() === label.toLowerCase(),
    )
    if (exists) {
      setNewSuppLabel('')
      return
    }
    setSupplements((prev) => [...prev, { id: generateId(), label }])
    setNewSuppLabel('')
  }

  const removeSupplement = (id: string) => {
    setSupplements((prev) => prev.filter((item) => item.id !== id))
  }

  const updateDraftField = (
    targetType: 'workout' | 'rest',
    field: keyof MacroTargets,
    value: string,
  ) => {
    setManualOverride(true)
    const numeric = Math.max(0, Math.round(safeNum(value)))
    if (targetType === 'workout') {
      setWorkoutDraft((prev) => ({ ...prev, [field]: numeric }))
    } else {
      setRestDraft((prev) => ({ ...prev, [field]: numeric }))
    }
  }

  const handleSave = async () => {
    if (saving) return
    const parsedAge = Number(age)
    const parsedHeight = Number(heightCm)
    const parsedWeight = Number(weightKg)
    const parsedGymDays = Number(gymDays)

    if (!Number.isFinite(parsedAge) || parsedAge < 13 || parsedAge > 95) {
      setError('Enter a valid age between 13 and 95.')
      return
    }
    if (!Number.isFinite(parsedHeight) || parsedHeight < 120 || parsedHeight > 230) {
      setError('Enter height in cm between 120 and 230.')
      return
    }
    if (!Number.isFinite(parsedWeight) || parsedWeight < 35 || parsedWeight > 220) {
      setError('Enter weight in kg between 35 and 220.')
      return
    }

    setSaving(true)
    setError(null)
    try {
      const saved = await upsertProfile({
        user_id: userId,
        age: Math.round(parsedAge),
        height_cm: Number(parsedHeight.toFixed(1)),
        weight_kg: Number(parsedWeight.toFixed(1)),
        sex,
        activity_level: activityLevel,
        gym_days_per_week: Math.min(7, Math.max(0, Math.round(parsedGymDays || 0))),
        goal,
        oil_style: oilStyle,
        workout_targets: manualOverride ? workoutDraft : autoCalc.workout,
        rest_targets: manualOverride ? restDraft : autoCalc.rest,
        manual_override: manualOverride,
        custom_measures: {
          ...(profile?.custom_measures ?? {}),
          supplements,
        },
      })
      onSaved(saved)
      onClose()
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to save profile right now.',
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-5">
      {/* Core stats */}
      <div className="grid grid-cols-3 gap-2.5">
        <label className="block">
          <span className="mb-1 block text-[11px] font-medium text-[var(--text-secondary)]">
            Age
          </span>
          <input
            type="number"
            inputMode="numeric"
            min={13}
            max={95}
            value={age}
            onChange={(e) => setAge(e.target.value)}
            className="tabular-nums theme-transition w-full rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-[11px] font-medium text-[var(--text-secondary)]">
            Height (cm)
          </span>
          <input
            type="number"
            inputMode="decimal"
            min={120}
            max={230}
            value={heightCm}
            onChange={(e) => setHeightCm(e.target.value)}
            className="tabular-nums theme-transition w-full rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-[11px] font-medium text-[var(--text-secondary)]">
            Weight (kg)
          </span>
          <input
            type="number"
            inputMode="decimal"
            step="0.1"
            min={35}
            max={220}
            value={weightKg}
            onChange={(e) => setWeightKg(e.target.value)}
            className="tabular-nums theme-transition w-full rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
          />
        </label>
      </div>

      {/* Sex & gym days */}
      <div className="grid grid-cols-3 gap-2.5">
        <div className="col-span-2">
          <span className="mb-1 block text-[11px] font-medium text-[var(--text-secondary)]">
            Sex
          </span>
          <div className="grid grid-cols-3 gap-1 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] p-1">
            {(['male', 'female', 'other'] as const).map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setSex(option)}
                className={`theme-transition rounded-lg py-1.5 text-xs font-medium capitalize ${
                  sex === option
                    ? 'bg-[var(--surface-elevated)] text-[var(--text-primary)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
                }`}
              >
                {option}
              </button>
            ))}
          </div>
        </div>
        <label className="block">
          <span className="mb-1 block text-[11px] font-medium text-[var(--text-secondary)]">
            Gym / wk
          </span>
          <input
            type="number"
            inputMode="numeric"
            min={0}
            max={7}
            value={gymDays}
            onChange={(e) => setGymDays(e.target.value)}
            className="tabular-nums theme-transition w-full rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
          />
        </label>
      </div>

      {/* Activity */}
      <label className="block">
        <span className="mb-1 block text-[11px] font-medium text-[var(--text-secondary)]">
          Activity level
        </span>
        <select
          value={activityLevel}
          onChange={(e) => setActivityLevel(normalizeActivityLevel(e.target.value))}
          className="theme-transition w-full rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2.5 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
        >
          {ACTIVITY_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label} — {opt.hint}
            </option>
          ))}
        </select>
      </label>

      {/* Goal */}
      <div>
        <span className="mb-1.5 block text-[11px] font-medium text-[var(--text-secondary)]">
          Goal
        </span>
        <div className="grid grid-cols-3 gap-1.5">
          {GOAL_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setGoal(opt.value)}
              className={`theme-transition rounded-xl border px-2 py-2 text-center text-xs font-medium ${
                goal === opt.value
                  ? 'border-[var(--accent)]/40 bg-[var(--accent-soft)] text-[var(--accent-text)]'
                  : 'border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Oil style */}
      <div>
        <span className="mb-1.5 block text-[11px] font-medium text-[var(--text-secondary)]">
          Cooking oil style
        </span>
        <div className="grid grid-cols-3 gap-1.5">
          {OIL_STYLE_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setOilStyle(opt.value)}
              className={`theme-transition rounded-xl border px-2 py-2 text-center ${
                oilStyle === opt.value
                  ? 'border-[var(--accent)]/40 bg-[var(--accent-soft)] text-[var(--accent-text)]'
                  : 'border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
              }`}
            >
              <span className="block text-xs font-medium">{opt.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Live target preview */}
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)] p-3.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
            {manualOverride ? 'Custom targets' : 'Estimated targets'}
          </span>
          {manualOverride && (
            <button
              type="button"
              onClick={handleRecalculate}
              className="inline-flex items-center gap-1 rounded-lg bg-[var(--accent-soft)] px-2 py-1 text-[11px] font-medium text-[var(--accent-text)] active:scale-95"
            >
              <RefreshCw className="h-3 w-3" />
              Recalculate from stats
            </button>
          )}
        </div>

        <div className="mt-2.5 grid grid-cols-2 gap-2.5">
          <TargetPreviewTile label="Workout day" targets={effectiveWorkout} />
          <TargetPreviewTile label="Rest day" targets={effectiveRest} />
        </div>

        {autoCalc.notice && (
          <p
            className={`mt-2.5 text-[11px] leading-relaxed ${
              autoCalc.isUnder18 ? 'text-[var(--warn)]' : 'text-[var(--text-muted)]'
            }`}
          >
            {autoCalc.notice}
          </p>
        )}
      </div>

      {/* Expandable manual override */}
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)]">
        <button
          type="button"
          onClick={() => setOverrideExpanded((prev) => !prev)}
          className="flex w-full items-center justify-between px-3.5 py-3 text-left text-xs font-medium text-[var(--text-primary)]"
        >
          <span>Manual target override</span>
          {overrideExpanded ? (
            <ChevronUp className="h-4 w-4 text-[var(--text-muted)]" />
          ) : (
            <ChevronDown className="h-4 w-4 text-[var(--text-muted)]" />
          )}
        </button>

        {overrideExpanded && (
          <div className="space-y-4 border-t border-[var(--border)] px-3.5 pb-4 pt-3">
            <OverrideGrid
              title="Workout day"
              targets={manualOverride ? workoutDraft : autoCalc.workout}
              onChange={(field, val) => updateDraftField('workout', field, val)}
            />
            <OverrideGrid
              title="Rest day"
              targets={manualOverride ? restDraft : autoCalc.rest}
              onChange={(field, val) => updateDraftField('rest', field, val)}
            />
          </div>
        )}
      </div>

      {/* Daily supplements checklist config */}
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)] p-3.5">
        <p className="text-xs font-medium text-[var(--text-primary)]">
          Daily supplements (optional)
        </p>
        <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
          Shown as quick-tick chips on Today only if you add at least one.
        </p>

        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {SUPPLEMENT_PRESETS.map((preset) => {
            const added = supplements.some(
              (s) => s.label.toLowerCase() === preset.toLowerCase(),
            )
            return (
              <button
                key={preset}
                type="button"
                onClick={() => addSupplement(preset)}
                disabled={added}
                className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  added
                    ? 'border-[var(--accent)]/30 bg-[var(--accent-soft)] text-[var(--accent-text)] opacity-60'
                    : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                }`}
              >
                + {preset}
              </button>
            )
          })}
        </div>

        <div className="mt-2.5 flex gap-2">
          <input
            type="text"
            value={newSuppLabel}
            onChange={(e) => setNewSuppLabel(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                addSupplement(newSuppLabel)
              }
            }}
            placeholder="Custom supplement (e.g. Fish Oil)"
            className="theme-transition min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
          />
          <button
            type="button"
            onClick={() => addSupplement(newSuppLabel)}
            className="inline-flex shrink-0 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface-elevated)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] active:scale-95"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>

        {supplements.length > 0 && (
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {supplements.map((item) => (
              <span
                key={item.id}
                className="inline-flex items-center gap-1 rounded-full bg-[var(--surface-elevated)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)]"
              >
                {item.label}
                <button
                  type="button"
                  onClick={() => removeSupplement(item.id)}
                  aria-label={`Remove ${item.label}`}
                  className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      {error && (
        <p
          role="alert"
          className="rounded-xl border border-[var(--warn)]/30 bg-[var(--warn-soft)] px-3.5 py-2.5 text-xs font-medium text-[var(--warn)]"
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
          'Save profile & targets'
        )}
      </button>
    </div>
  )
}

function TargetPreviewTile({
  label,
  targets,
}: {
  label: string
  targets: MacroTargets
}) {
  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2.5">
      <p className="text-[11px] font-medium text-[var(--text-secondary)]">{label}</p>
      <p className="tabular-nums mt-0.5 text-base font-semibold text-[var(--text-primary)]">
        {formatKcal(targets.calories)}{' '}
        <span className="text-[11px] font-normal text-[var(--text-muted)]">kcal</span>
      </p>
      <p className="tabular-nums mt-1 text-[10px] text-[var(--text-muted)]">
        P {targets.protein_g}g · C {targets.carbs_g}g · F {targets.fat_g}g
      </p>
    </div>
  )
}

function OverrideGrid({
  title,
  targets,
  onChange,
}: {
  title: string
  targets: MacroTargets
  onChange: (field: keyof MacroTargets, value: string) => void
}) {
  const fields: Array<{ key: keyof MacroTargets; label: string }> = [
    { key: 'calories', label: 'kcal' },
    { key: 'protein_g', label: 'Protein (g)' },
    { key: 'carbs_g', label: 'Carbs (g)' },
    { key: 'fat_g', label: 'Fat (g)' },
    { key: 'fiber_g', label: 'Fiber (g)' },
    { key: 'water_ml', label: 'Water (ml)' },
  ]

  return (
    <div>
      <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
        {title}
      </p>
      <div className="grid grid-cols-3 gap-2">
        {fields.map((f) => (
          <label key={f.key} className="block">
            <span className="mb-1 block text-[10px] text-[var(--text-secondary)]">
              {f.label}
            </span>
            <input
              type="number"
              inputMode="numeric"
              min={0}
              value={targets[f.key] ?? 0}
              onChange={(e) => onChange(f.key, e.target.value)}
              className="tabular-nums w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
            />
          </label>
        ))}
      </div>
    </div>
  )
}
