import { useState } from 'react'
import { computeBalance, formatKcal } from '../lib/nutrition'

interface CalorieRingProps {
  consumed: number
  target: number
  size?: number
  showConsumed?: boolean
  onToggle?: () => void
}

export function CalorieRing({
  consumed,
  target,
  size = 164,
  showConsumed: controlledShowConsumed,
  onToggle,
}: CalorieRingProps) {
  const [internalShowConsumed, setInternalShowConsumed] = useState(false)
  const showConsumed = controlledShowConsumed ?? internalShowConsumed
  const handleToggle = onToggle ?? (() => setInternalShowConsumed((prev) => !prev))
  const balance = computeBalance(consumed, target)
  const strokeWidth = 11
  const radius = (size - strokeWidth) / 2
  const circumference = 2 * Math.PI * radius
  const clampedRatio = Math.min(1, Math.max(0, balance.ratio))
  const dashOffset = circumference * (1 - clampedRatio)
  const strokeColor = balance.isOver ? 'var(--warn)' : 'var(--accent)'

  return (
    <button
      type="button"
      onClick={handleToggle}
      aria-label={
        showConsumed
          ? 'Showing consumed calories. Tap to show remaining calories.'
          : 'Showing remaining calories. Tap to show consumed calories.'
      }
      className="group relative flex shrink-0 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-4 active:scale-[0.985]"
      style={{ width: size, height: size }}
    >
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="-rotate-90"
        aria-hidden="true"
      >
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="var(--border-strong)"
          strokeWidth={strokeWidth}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={strokeColor}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          style={{
            transition: 'stroke-dashoffset 280ms ease-out, stroke 220ms ease',
          }}
        />
      </svg>

      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-3 text-center">
        {showConsumed ? (
          <>
            <span className="tabular-nums text-[28px] font-semibold leading-none tracking-tight text-[var(--text-primary)]">
              {formatKcal(balance.consumed)}
            </span>
            <span className="tabular-nums mt-1.5 text-[11px] font-medium text-[var(--text-secondary)]">
              of {formatKcal(balance.target)} kcal
            </span>
          </>
        ) : balance.isOver ? (
          <>
            <span className="tabular-nums text-[26px] font-semibold leading-none tracking-tight text-[var(--warn)]">
              +{formatKcal(balance.over)}
            </span>
            <span className="mt-1.5 text-[11px] font-medium text-[var(--warn)]">
              kcal over
            </span>
          </>
        ) : (
          <>
            <span className="tabular-nums text-[28px] font-semibold leading-none tracking-tight text-[var(--text-primary)]">
              {formatKcal(balance.remaining)}
            </span>
            <span className="mt-1.5 text-[11px] font-medium text-[var(--text-secondary)]">
              kcal left
            </span>
          </>
        )}
        <span className="mt-1 text-[9px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
          Tap to flip
        </span>
      </div>
    </button>
  )
}
