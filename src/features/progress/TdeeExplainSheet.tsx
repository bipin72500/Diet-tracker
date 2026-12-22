import { BottomSheet } from '../../components/BottomSheet'
import type { AdaptiveTdeeEstimate } from '../../lib/adaptiveEngine'
import { formatKcal } from '../../lib/nutrition'

interface TdeeExplainSheetProps {
  open: boolean
  estimate: AdaptiveTdeeEstimate
  onClose: () => void
}

export function TdeeExplainSheet({
  open,
  estimate,
  onClose,
}: TdeeExplainSheetProps) {
  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="How maintenance is estimated"
      subtitle="Shrinkage-blended adaptive TDEE model"
    >
      <div className="space-y-4 text-xs leading-relaxed text-[var(--text-secondary)]">
        <div className="grid grid-cols-3 gap-2 rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)] p-3 text-center">
          <div>
            <p className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
              Prior
            </p>
            <p className="tabular-nums mt-0.5 text-sm font-semibold text-[var(--text-primary)]">
              {formatKcal(estimate.priorTdee)}
            </p>
          </div>
          <div>
            <p className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
              Observed
            </p>
            <p className="tabular-nums mt-0.5 text-sm font-semibold text-[var(--text-primary)]">
              {estimate.rawTdee !== null ? formatKcal(estimate.rawTdee) : '—'}
            </p>
          </div>
          <div>
            <p className="text-[10px] uppercase tracking-wider text-[var(--accent-text)]">
              Blended
            </p>
            <p className="tabular-nums mt-0.5 text-sm font-semibold text-[var(--text-primary)]">
              {formatKcal(estimate.estimatedTdee)}
            </p>
          </div>
        </div>

        <div className="space-y-2 rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)] p-3.5">
          <div className="flex justify-between">
            <span>Confidence level</span>
            <span className="tabular-nums font-semibold text-[var(--text-primary)]">
              {estimate.confidenceLabel} ({Math.round(estimate.confidenceScore * 100)}%)
            </span>
          </div>
          <div className="flex justify-between">
            <span>Observed blend weight</span>
            <span className="tabular-nums font-medium text-[var(--text-primary)]">
              {Math.round(estimate.blendWeight * 100)}%
            </span>
          </div>
          <div className="flex justify-between">
            <span>Complete log days (28d)</span>
            <span className="tabular-nums font-medium text-[var(--text-primary)]">
              {estimate.completeDays}
            </span>
          </div>
          <div className="flex justify-between">
            <span>Weigh-ins / span (28d)</span>
            <span className="tabular-nums font-medium text-[var(--text-primary)]">
              {estimate.weighInCount} logs · {estimate.spanDays} days
            </span>
          </div>
          <div className="flex justify-between">
            <span>Weight trend slope</span>
            <span className="tabular-nums font-medium text-[var(--text-primary)]">
              {estimate.slopeKgPerWeek !== null
                ? `${estimate.slopeKgPerWeek > 0 ? '+' : ''}${estimate.slopeKgPerWeek.toFixed(2)} kg/wk`
                : '—'}
            </span>
          </div>
        </div>

        <p className="text-[11px] text-[var(--text-muted)]">
          PlateLog uses an approximate mixed-tissue energy-density constant of{' '}
          <span className="tabular-nums font-medium text-[var(--text-secondary)]">
            7,700 kcal/kg
          </span>{' '}
          paired with gap-aware EMA trend weight and excludes partial logs so short-term
          water swings never whiplash your targets.
        </p>
      </div>
    </BottomSheet>
  )
}
