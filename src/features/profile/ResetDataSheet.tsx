import { AlertTriangle, Loader2 } from 'lucide-react'
import { useState } from 'react'
import { BottomSheet } from '../../components/BottomSheet'
import { resetUserAccountData } from '../../lib/data'

interface ResetDataSheetProps {
  open: boolean
  userId: string
  onClose: () => void
  onResetComplete: (includedProfile: boolean) => void
}

export function ResetDataSheet({
  open,
  userId,
  onClose,
  onResetComplete,
}: ResetDataSheetProps) {
  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="Reset account data"
      subtitle="Permanent action — consider exporting a JSON backup first"
    >
      {open && (
        <ResetDataForm
          userId={userId}
          onClose={onClose}
          onResetComplete={onResetComplete}
        />
      )}
    </BottomSheet>
  )
}

function ResetDataForm({
  userId,
  onClose,
  onResetComplete,
}: {
  userId: string
  onClose: () => void
  onResetComplete: (includedProfile: boolean) => void
}) {
  const [confirmText, setConfirmText] = useState('')
  const [includeProfile, setIncludeProfile] = useState(false)
  const [resetting, setResetting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const confirmed = confirmText === 'DELETE'

  const handleReset = async () => {
    if (!confirmed || resetting) return
    setResetting(true)
    setError(null)
    try {
      await resetUserAccountData(userId, includeProfile)
      onResetComplete(includeProfile)
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Reset failed. Try again.')
    } finally {
      setResetting(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-[var(--warn)]/30 bg-[var(--warn-soft)] p-3.5 text-xs text-[var(--warn)]">
        <div className="flex items-start gap-2.5">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="space-y-2">
            <p className="font-semibold">This will permanently erase (your account only):</p>
            <ul className="list-disc space-y-0.5 pl-4 text-[11px] opacity-95">
              <li>All meal entries &amp; daily logs</li>
              <li>Default meal plans &amp; saved recipes</li>
              <li>Personal/cached foods &amp; learned scan memory</li>
              {includeProfile && <li>Profile stats, targets &amp; smart defaults</li>}
            </ul>
          </div>
        </div>
      </div>

      <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)] p-3.5 text-xs text-[var(--text-secondary)]">
        <p className="font-semibold text-[var(--text-primary)]">Kept completely safe:</p>
        <p className="mt-1 text-[11px]">
          Your login account, invite allowlist, daily scan quota history, the 124
          global Indian starter foods, and all non-diet IronLog workout data.
        </p>
      </div>

      <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3.5 py-2.5 text-xs text-[var(--text-primary)]">
        <input
          type="checkbox"
          checked={includeProfile}
          onChange={(e) => setIncludeProfile(e.target.checked)}
          className="h-4 w-4 accent-[var(--warn)]"
        />
        Also reset profile stats, targets &amp; smart defaults
      </label>

      <label className="block">
        <span className="mb-1.5 block text-xs text-[var(--text-secondary)]">
          Type <span className="font-mono font-semibold text-[var(--text-primary)]">DELETE</span> to confirm
        </span>
        <input
          type="text"
          autoComplete="off"
          value={confirmText}
          onChange={(e) => setConfirmText(e.target.value)}
          placeholder="DELETE"
          className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3.5 py-2.5 font-mono text-sm text-[var(--text-primary)] focus:border-[var(--warn)] focus:outline-none"
        />
      </label>

      {error && (
        <p role="alert" className="text-xs font-medium text-[var(--warn)]">
          {error}
        </p>
      )}

      <button
        type="button"
        disabled={!confirmed || resetting}
        onClick={() => {
          void handleReset()
        }}
        className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--warn)] px-4 py-3 text-sm font-semibold text-[#1a1100] transition-opacity disabled:opacity-40"
      >
        {resetting ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            Resetting...
          </>
        ) : (
          'Erase my PlateLog data'
        )}
      </button>
    </div>
  )
}
