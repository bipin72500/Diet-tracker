import {
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Scatter,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import type { DailyAggregate } from '../../lib/analytics'
import { parseLocalDateKey } from '../../lib/date'
import { formatGrams, formatKcal } from '../../lib/nutrition'

export type ChartMetric = 'calories' | 'protein_g' | 'carbs_g' | 'fat_g' | 'fiber_g'

const METRIC_LABELS: Record<ChartMetric, { label: string; unit: string }> = {
  calories: { label: 'Calories', unit: 'kcal' },
  protein_g: { label: 'Protein', unit: 'g' },
  carbs_g: { label: 'Carbs', unit: 'g' },
  fat_g: { label: 'Fat', unit: 'g' },
  fiber_g: { label: 'Fiber', unit: 'g' },
}

function formatShortTick(dateKey: string): string {
  const date = parseLocalDateKey(dateKey)
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}

export function BodyweightChart({ days }: { days: readonly DailyAggregate[] }) {
  const hasAnyWeighIn = days.some((d) => d.bodyweightKg !== null)
  if (!hasAnyWeighIn) {
    return (
      <div className="flex h-[180px] items-center justify-center rounded-2xl border border-dashed border-[var(--border-strong)] px-4 text-center text-xs text-[var(--text-muted)]">
        Log a few morning weigh-ins on Today to see your raw scale dots and smoothed EMA trend line.
      </div>
    )
  }

  const values: number[] = []
  for (const d of days) {
    if (d.bodyweightKg !== null) values.push(d.bodyweightKg)
    if (d.trendWeightKg !== null) values.push(d.trendWeightKg)
  }
  const minVal = Math.floor(Math.min(...values) - 0.8)
  const maxVal = Math.ceil(Math.max(...values) + 0.8)

  const chartData = days.map((d) => ({
    date: d.date,
    label: formatShortTick(d.date),
    rawKg: d.bodyweightKg,
    trendKg: d.trendWeightKg,
  }))

  return (
    <div className="h-[196px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={chartData} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
          <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
          <XAxis
            dataKey="label"
            tick={{ fontSize: 10, fill: 'var(--text-muted)' }}
            axisLine={false}
            tickLine={false}
            minTickGap={26}
          />
          <YAxis
            domain={[minVal, maxVal]}
            tick={{ fontSize: 10, fill: 'var(--text-muted)' }}
            axisLine={false}
            tickLine={false}
            tickCount={4}
          />
          <Tooltip
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null
              const row = payload[0]?.payload as {
                date: string
                rawKg: number | null
                trendKg: number | null
              }
              return (
                <div className="rounded-xl border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-3 py-2 text-[11px] shadow-lg">
                  <p className="tabular-nums font-semibold text-[var(--text-primary)]">
                    {formatShortTick(row.date)}
                  </p>
                  <p className="tabular-nums mt-0.5 text-[var(--text-secondary)]">
                    Scale: {row.rawKg !== null ? `${row.rawKg.toFixed(1)} kg` : 'Not logged'}
                  </p>
                  <p className="tabular-nums text-[var(--accent-text)]">
                    EMA trend:{' '}
                    {row.trendKg !== null ? `${row.trendKg.toFixed(2)} kg` : '—'}
                  </p>
                </div>
              )
            }}
          />
          <Line
            type="monotone"
            dataKey="trendKg"
            stroke="var(--accent)"
            strokeWidth={2.5}
            dot={false}
            activeDot={{ r: 4, fill: 'var(--accent)' }}
            connectNulls
            isAnimationActive={false}
          />
          <Scatter
            dataKey="rawKg"
            fill="var(--text-secondary)"
            fillOpacity={0.75}
            isAnimationActive={false}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  )
}

export function IntakeMacroChart({
  days,
  metric,
  onChangeMetric,
}: {
  days: readonly DailyAggregate[]
  metric: ChartMetric
  onChangeMetric: (next: ChartMetric) => void
}) {
  const meta = METRIC_LABELS[metric]
  const hasAnyData = days.some((d) => d.completeness !== 'missing')

  const chartData = days.map((d) => {
    const val = d.completeness === 'missing' ? null : d.eaten[metric]
    const targetVal = d.target ? d.target[metric] : null
    const isOver =
      val !== null &&
      targetVal !== null &&
      targetVal > 0 &&
      val > targetVal * (metric === 'calories' ? 1.05 : 1.15)
    return {
      date: d.date,
      label: formatShortTick(d.date),
      value: val !== null ? Number(val.toFixed(1)) : null,
      target: targetVal,
      completeness: d.completeness,
      dayType: d.dayType,
      isOver,
    }
  })

  return (
    <div className="space-y-3">
      {!hasAnyData ? (
        <div className="flex h-[180px] items-center justify-center rounded-2xl border border-dashed border-[var(--border-strong)] px-4 text-center text-xs text-[var(--text-muted)]">
          Mark meals as Eaten on Today to populate your {meta.label.toLowerCase()} chart. Missing days are never zero-filled.
        </div>
      ) : (
        <div className="h-[196px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={chartData} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
              <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 10, fill: 'var(--text-muted)' }}
                axisLine={false}
                tickLine={false}
                minTickGap={26}
              />
              <YAxis
                tick={{ fontSize: 10, fill: 'var(--text-muted)' }}
                axisLine={false}
                tickLine={false}
                tickCount={4}
              />
              <Tooltip
                cursor={{ fill: 'rgba(128,128,128,0.08)' }}
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null
                  const row = payload[0]?.payload as {
                    date: string
                    value: number | null
                    target: number | null
                    completeness: string
                    dayType: string
                  }
                  const fmtVal = (v: number) =>
                    metric === 'calories'
                      ? `${formatKcal(v)} kcal`
                      : `${formatGrams(v)} g`
                  return (
                    <div className="rounded-xl border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-3 py-2 text-[11px] shadow-lg">
                      <p className="tabular-nums font-semibold text-[var(--text-primary)]">
                        {formatShortTick(row.date)} · {row.dayType}
                      </p>
                      <p className="tabular-nums mt-0.5 text-[var(--text-primary)]">
                        {row.value !== null ? fmtVal(row.value) : 'No eaten logs'}
                      </p>
                      {row.target !== null && (
                        <p className="tabular-nums text-[var(--text-muted)]">
                          Target: {fmtVal(row.target)}
                        </p>
                      )}
                      {row.completeness === 'partial' && (
                        <p className="mt-0.5 text-[10px] font-medium text-[var(--warn)]">
                          Partial day (excluded from avg)
                        </p>
                      )}
                    </div>
                  )
                }}
              />
              <Bar dataKey="value" radius={[5, 5, 0, 0]} maxBarSize={24} isAnimationActive={false}>
                {chartData.map((entry) => {
                  const fill =
                    entry.completeness === 'partial'
                      ? 'var(--text-muted)'
                      : entry.isOver
                        ? 'var(--warn)'
                        : 'var(--accent)'
                  const opacity = entry.completeness === 'partial' ? 0.35 : 0.9
                  return <Cell key={entry.date} fill={fill} fillOpacity={opacity} />
                })}
              </Bar>
              <Line
                type="stepAfter"
                dataKey="target"
                stroke="var(--text-secondary)"
                strokeWidth={1.25}
                strokeDasharray="4 4"
                dot={false}
                connectNulls
                isAnimationActive={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}

      {/* Compact metric switcher */}
      <div className="flex flex-wrap gap-1.5">
        {(['calories', 'protein_g', 'carbs_g', 'fat_g', 'fiber_g'] as const).map(
          (key) => (
            <button
              key={key}
              type="button"
              onClick={() => onChangeMetric(key)}
              className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors ${
                metric === key
                  ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                  : 'border border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-secondary)]'
              }`}
            >
              {METRIC_LABELS[key].label}
            </button>
          ),
        )}
      </div>
    </div>
  )
}
