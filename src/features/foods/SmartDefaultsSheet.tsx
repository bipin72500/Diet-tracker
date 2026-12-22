import { Loader2, RotateCcw } from 'lucide-react'
import { useState } from 'react'
import { BottomSheet } from '../../components/BottomSheet'
import { upsertProfile } from '../../lib/data'
import {
  CALIBRATION_META,
  DEFAULT_CUSTOM_MEASURES,
  extractCustomMeasures,
} from '../../lib/foodUnits'
import { normalizeOilStyle, OIL_STYLE_OPTIONS } from '../../lib/targets'
import type { CalibrationKey, CustomMeasures, DietProfile, OilStyle } from '../../types/database'

interface SmartDefaultsSheetProps {
  open: boolean
  userId: string
  profile: DietProfile | null
  onClose: () => void
  onSaved: (updated: DietProfile) => void
}

export function SmartDefaultsSheet({
  open,
  userId,
  profile,
  onClose,
  onSaved,
}: SmartDefaultsSheetProps) {
  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="Smart defaults"
      subtitle="Calibrate household utensils & cooking oil style"
    >
      {open && (
        <SmartDefaultsForm
          key={profile?.updated_at ?? 'defaults-new'}
          userId={userId}
          profile={profile}
          onClose={onClose}
          onSaved={onSaved}
        />
      )}
    </BottomSheet>
  )
}

function SmartDefaultsForm({
  userId,
  profile,
  onClose,
  onSaved,
}: {
  userId: string
  profile: DietProfile | null
  onClose: () => void
  onSaved: (updated: DietProfile) => void
}) {
  const [measures, setMeasures] = useState<CustomMeasures>(() =>
    extractCustomMeasures(profile),
  )
  const [oilStyle, setOilStyle] = useState<OilStyle>(() =>
    normalizeOilStyle(profile?.oil_style),
  )
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const updateMeasure = (key: CalibrationKey, raw: string) => {
    const val = Number(raw)
    setMeasures((prev) => ({
      ...prev,
      [key]: Number.isFinite(val) ? val : 0,
    }))
  }

  const handleReset = () => {
    setMeasures({ ...DEFAULT_CUSTOM_MEASURES })
  }

  const handleSave = async () => {
    if (saving) return
    const sanitized: CustomMeasures = { ...DEFAULT_CUSTOM_MEASURES }
    for (const meta of CALIBRATION_META) {
      const val = Number(measures[meta.key])
      if (!Number.isFinite(val) || val < meta.min || val > meta.max) {
        setError(`${meta.label} should be between ${meta.min} and ${meta.max} ${meta.suffix}.`)
        return
      }
      sanitized[meta.key] = Math.round(val)
    }

    setSaving(true)
    setError(null)
    try {
      // Safely merge with existing custom_measures so supplements config is NEVER wiped
      const saved = await upsertProfile({
        user_id: userId,
        age: profile?.age ?? null,
        height_cm: profile?.height_cm ?? null,
        weight_kg: profile?.weight_kg ?? null,
        sex: profile?.sex ?? null,
        activity_level: profile?.activity_level ?? null,
        gym_days_per_week: profile?.gym_days_per_week ?? null,
        goal: profile?.goal ?? null,
        oil_style: oilStyle,
        workout_targets: profile?.workout_targets ?? null,
        rest_targets: profile?.rest_targets ?? null,
        manual_override: Boolean(profile?.manual_override),
        custom_measures: {
          ...(profile?.custom_measures ?? {}),
          measures: sanitized,
        },
      })
      onSaved(saved)
      onClose()
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to save smart defaults.',
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-5">
      {/* Cooking oil baseline */}
      <div>
        <span className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
          Default home cooking oil style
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
                  : 'border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-secondary)]'
              }`}
            >
              <span className="block text-xs font-medium">{opt.label}</span>
              <span className="mt-0.5 block text-[10px] text-[var(--text-muted)]">
                {opt.hint}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Household measures calibration */}
      <div className="space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)] p-3.5">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-medium text-[var(--text-primary)]">
            Utensil calibration
          </p>
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1 rounded-lg bg-[var(--surface)] border border-[var(--border)] px-2 py-1 text-[10px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] active:scale-95"
          >
            <RotateCcw className="h-3 w-3" />
            Reset to standard
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          {CALIBRATION_META.map((meta) => (
            <label key={meta.key} className="block">
              <span className="mb-1 block text-[11px] text-[var(--text-secondary)]">
                {meta.label} ({meta.suffix})
              </span>
              <input
                type="number"
                inputMode="numeric"
                min={meta.min}
                max={meta.max}
                value={measures[meta.key]}
                onChange={(e) => updateMeasure(meta.key, e.target.value)}
                className="tabular-nums w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
              />
            </label>
          ))}
        </div>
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
            Saving...
          </>
        ) : (
          'Save smart defaults'
        )}
      </button>
    </div>
  )
}
