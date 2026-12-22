import type { DailyAggregate } from './analytics'
import { getLocalDateKey } from './date'
import { normalizeNutrients } from './nutrition'
import type {
  DietDailyLog,
  DietDefaultPlan,
  DietEntry,
  DietFood,
  DietProfile,
  DietRecipe,
  DietScanMemory,
} from '../types/database'

export const CSV_UTF8_BOM = '\uFEFF'

/** Escapes a single cell according to RFC 4180 CSV rules. */
export function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return ''
  const str = String(value)
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`
  }
  return str
}

/** Builds an RFC-4180 CSV string prefixed with UTF-8 BOM for clean Excel/Sheets import. */
export function buildCsv(
  headers: readonly string[],
  rows: ReadonlyArray<ReadonlyArray<unknown>>,
): string {
  const headerLine = headers.map(escapeCsvCell).join(',')
  const dataLines = rows.map((row) => row.map(escapeCsvCell).join(','))
  return `${CSV_UTF8_BOM}${[headerLine, ...dataLines].join('\r\n')}\r\n`
}

export function buildEntriesCsv(
  entries: readonly DietEntry[],
  dailyLogs: readonly DietDailyLog[],
): string {
  const dayTypeByDate = new Map<string, string>()
  for (const log of dailyLogs) {
    dayTypeByDate.set(log.log_date, log.day_type)
  }

  const headers = [
    'date',
    'day_type',
    'meal_slot',
    'title',
    'quantity',
    'unit',
    'grams_equiv',
    'is_eaten',
    'is_outside',
    'auto_oil_tsp',
    'source_tag',
    'calories',
    'protein_g',
    'carbs_g',
    'fat_g',
    'fiber_g',
  ]

  const rows = entries.map((e) => {
    const n = normalizeNutrients(e.nutrients)
    return [
      e.log_date,
      dayTypeByDate.get(e.log_date) ?? 'workout',
      e.meal_slot,
      e.title,
      e.quantity,
      e.unit,
      e.grams_equiv ?? '',
      e.is_eaten,
      e.is_outside,
      e.auto_oil_tsp ?? '',
      e.source_tag,
      Number(n.calories.toFixed(1)),
      Number(n.protein_g.toFixed(1)),
      Number(n.carbs_g.toFixed(1)),
      Number(n.fat_g.toFixed(1)),
      Number(n.fiber_g.toFixed(1)),
    ]
  })

  return buildCsv(headers, rows)
}

export function buildDailySummaryCsv(aggregates: readonly DailyAggregate[]): string {
  const headers = [
    'date',
    'day_type',
    'complete_status',
    'eaten_kcal',
    'protein_g',
    'carbs_g',
    'fat_g',
    'fiber_g',
    'water_ml',
    'bodyweight_kg',
    'trend_weight_kg',
    'daily_note',
  ]

  const rows = aggregates.map((d) => [
    d.date,
    d.dayType,
    d.completeness,
    Number(d.eaten.calories.toFixed(1)),
    Number(d.eaten.protein_g.toFixed(1)),
    Number(d.eaten.carbs_g.toFixed(1)),
    Number(d.eaten.fat_g.toFixed(1)),
    Number(d.eaten.fiber_g.toFixed(1)),
    d.waterMl,
    d.bodyweightKg ?? '',
    d.trendWeightKg !== null ? Number(d.trendWeightKg.toFixed(2)) : '',
    d.dailyNote ?? '',
  ])

  return buildCsv(headers, rows)
}

export interface PlateLogBackupV1 {
  schema_version: 1
  exported_at: string
  local_date: string
  profile: DietProfile | null
  personal_foods: DietFood[]
  recipes: DietRecipe[]
  default_plans: DietDefaultPlan[]
  daily_logs: DietDailyLog[]
  entries: DietEntry[]
  scan_memory: DietScanMemory[]
}

export function buildBackupJson(data: {
  profile: DietProfile | null
  personal_foods: DietFood[]
  recipes: DietRecipe[]
  default_plans: DietDefaultPlan[]
  daily_logs: DietDailyLog[]
  entries: DietEntry[]
  scan_memory: DietScanMemory[]
}): { filename: string; json: string; payload: PlateLogBackupV1 } {
  const localDate = getLocalDateKey()
  const payload: PlateLogBackupV1 = {
    schema_version: 1,
    exported_at: new Date().toISOString(),
    local_date: localDate,
    profile: data.profile,
    personal_foods: data.personal_foods,
    recipes: data.recipes,
    default_plans: data.default_plans,
    daily_logs: data.daily_logs,
    entries: data.entries,
    scan_memory: data.scan_memory,
  }
  return {
    filename: `platelog-backup-${localDate}.json`,
    json: JSON.stringify(payload, null, 2),
    payload,
  }
}

export function triggerFileDownload(
  content: string,
  filename: string,
  mimeType: string,
): void {
  const blob = new Blob([content], { type: mimeType })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
