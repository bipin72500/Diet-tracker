import { Download, FileJson, FileSpreadsheet, Loader2 } from 'lucide-react'
import { useState } from 'react'
import { BottomSheet } from '../../components/BottomSheet'
import { buildDailyAggregates, daysBetweenKeys } from '../../lib/analytics'
import {
  fetchAllUserDailyLogsPaginated,
  fetchAllUserEntriesPaginated,
  fetchAllUserScanMemory,
  fetchDefaultPlans,
  fetchFoods,
  fetchRecipes,
} from '../../lib/data'
import { getLocalDateKey } from '../../lib/date'
import {
  buildBackupJson,
  buildDailySummaryCsv,
  buildEntriesCsv,
  triggerFileDownload,
} from '../../lib/exportData'
import type { DietProfile } from '../../types/database'

interface DataBackupSheetProps {
  open: boolean
  userId: string
  profile: DietProfile | null
  onClose: () => void
  onExported: (message: string) => void
}

export function DataBackupSheet({
  open,
  userId,
  profile,
  onClose,
  onExported,
}: DataBackupSheetProps) {
  const [busy, setBusy] = useState<'entries' | 'summary' | 'json' | null>(null)
  const [error, setError] = useState<string | null>(null)

  const handleEntriesCsv = async () => {
    if (busy) return
    setBusy('entries')
    setError(null)
    try {
      const [entries, logs] = await Promise.all([
        fetchAllUserEntriesPaginated(userId),
        fetchAllUserDailyLogsPaginated(userId),
      ])
      const csv = buildEntriesCsv(entries, logs)
      const filename = `platelog-entries-${getLocalDateKey()}.csv`
      triggerFileDownload(csv, filename, 'text/csv;charset=utf-8')
      onExported(`Exported ${entries.length} entries to CSV`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to export CSV.')
    } finally {
      setBusy(null)
    }
  }

  const handleSummaryCsv = async () => {
    if (busy) return
    setBusy('summary')
    setError(null)
    try {
      const [entries, logs] = await Promise.all([
        fetchAllUserEntriesPaginated(userId),
        fetchAllUserDailyLogsPaginated(userId),
      ])
      const allDates = [
        ...entries.map((e) => e.log_date),
        ...logs.map((l) => l.log_date),
      ].sort()
      const todayKey = getLocalDateKey()
      const windowDays =
        allDates.length > 0
          ? Math.max(7, Math.min(3650, daysBetweenKeys(allDates[0], todayKey) + 1))
          : 7
      const { days } = buildDailyAggregates({
        entries,
        dailyLogs: logs,
        profile,
        windowDays,
        endDateKey: todayKey,
      })
      const csv = buildDailySummaryCsv(days)
      const filename = `platelog-daily-summary-${todayKey}.csv`
      triggerFileDownload(csv, filename, 'text/csv;charset=utf-8')
      onExported(`Exported ${days.length} days summary to CSV`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to export summary CSV.')
    } finally {
      setBusy(null)
    }
  }

  const handleJsonBackup = async () => {
    if (busy) return
    setBusy('json')
    setError(null)
    try {
      const [foods, recipes, plans, logs, entries, scanMemory] = await Promise.all([
        fetchFoods(userId),
        fetchRecipes(userId),
        fetchDefaultPlans(userId),
        fetchAllUserDailyLogsPaginated(userId),
        fetchAllUserEntriesPaginated(userId),
        fetchAllUserScanMemory(userId),
      ])
      const personalFoods = foods.filter((f) => f.user_id === userId)
      const { filename, json } = buildBackupJson({
        profile,
        personal_foods: personalFoods,
        recipes,
        default_plans: plans,
        daily_logs: logs,
        entries,
        scan_memory: scanMemory,
      })
      triggerFileDownload(json, filename, 'application/json;charset=utf-8')
      onExported(
        `Backup saved (${entries.length} entries, ${recipes.length} recipes, ${personalFoods.length} foods)`,
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to export JSON backup.')
    } finally {
      setBusy(null)
    }
  }

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="Export data & backups"
      subtitle="UTF-8 BOM CSV for Excel/Sheets · Versioned JSON backup"
    >
      <div className="space-y-2.5">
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
          disabled={Boolean(busy)}
          onClick={() => {
            void handleEntriesCsv()
          }}
          className="theme-transition flex w-full items-center gap-3.5 rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)] p-4 text-left hover:border-[var(--border-strong)] disabled:opacity-60"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent-text)]">
            {busy === 'entries' ? (
              <Loader2 className="h-4.5 w-4.5 animate-spin" />
            ) : (
              <FileSpreadsheet className="h-4.5 w-4.5" />
            )}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-[var(--text-primary)]">
              Meal Entries CSV
            </p>
            <p className="text-xs text-[var(--text-secondary)]">
              Every logged meal row with macros, units &amp; oil est.
            </p>
          </div>
          <Download className="h-4 w-4 text-[var(--text-muted)]" />
        </button>

        <button
          type="button"
          disabled={Boolean(busy)}
          onClick={() => {
            void handleSummaryCsv()
          }}
          className="theme-transition flex w-full items-center gap-3.5 rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)] p-4 text-left hover:border-[var(--border-strong)] disabled:opacity-60"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--surface-elevated)] text-[var(--text-primary)]">
            {busy === 'summary' ? (
              <Loader2 className="h-4.5 w-4.5 animate-spin" />
            ) : (
              <FileSpreadsheet className="h-4.5 w-4.5" />
            )}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-[var(--text-primary)]">
              Daily Summary CSV
            </p>
            <p className="text-xs text-[var(--text-secondary)]">
              Daily totals, completeness, water, scale &amp; EMA trend weight
            </p>
          </div>
          <Download className="h-4 w-4 text-[var(--text-muted)]" />
        </button>

        <button
          type="button"
          disabled={Boolean(busy)}
          onClick={() => {
            void handleJsonBackup()
          }}
          className="theme-transition flex w-full items-center gap-3.5 rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)] p-4 text-left hover:border-[var(--border-strong)] disabled:opacity-60"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--surface-elevated)] text-[var(--text-primary)]">
            {busy === 'json' ? (
              <Loader2 className="h-4.5 w-4.5 animate-spin" />
            ) : (
              <FileJson className="h-4.5 w-4.5" />
            )}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-[var(--text-primary)]">
              Full JSON Backup (v1)
            </p>
            <p className="text-xs text-[var(--text-secondary)]">
              Profile, custom foods, recipes, plans, logs, entries &amp; memory
            </p>
          </div>
          <Download className="h-4 w-4 text-[var(--text-muted)]" />
        </button>
      </div>
    </BottomSheet>
  )
}
