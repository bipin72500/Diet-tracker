import {
  AlertTriangle,
  Camera,
  ImagePlus,
  Loader2,
  Mic,
  Plus,
  Search,
  Sparkles,
  X,
} from 'lucide-react'
import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { BottomSheet } from '../../components/BottomSheet'
import { getLocalDateKey } from '../../lib/date'
import {
  formatBytesCompact,
  prepareScanImage,
  releaseScanImages,
  type PreparedScanImage,
} from '../../lib/imagePrep'
import { callScanMealApi, ScanApiError } from '../../lib/scanClient'
import type { CustomMeasures, DietScanMemory } from '../../types/database'
import type {
  ScanModeHint,
  ScanQuotaInfo,
  ScanResultPayload,
} from '../../types/scan'

interface ScanCaptureSheetProps {
  open: boolean
  userId: string
  selectedDate: string
  oilStyle: string
  customMeasures: CustomMeasures
  memory: DietScanMemory[]
  scansUsedToday: number
  dailyLimit: number
  onClose: () => void
  onOpenManualSearch: () => void
  onScanSuccess: (params: {
    result: ScanResultPayload
    images: PreparedScanImage[]
    quota: ScanQuotaInfo
  }) => void
  onQuotaUpdated: (used: number) => void
}

const MODE_CHIPS: ReadonlyArray<{ id: ScanModeHint; label: string }> = [
  { id: 'auto', label: 'Auto' },
  { id: 'plate', label: 'Plate' },
  { id: 'nutrition_label', label: 'Label' },
  { id: 'kitchen_scale', label: 'Scale' },
  { id: 'diet_chart', label: 'Chart' },
]

const SCAN_STEPS = [
  'Checking photo…',
  'Reading items…',
  'Matching Indian DB…',
  'Auditing macros…',
]

type SpeechRecognitionCtor = new () => {
  lang: string
  interimResults: boolean
  maxAlternatives: number
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null
  onerror: (() => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
}

function getSpeechCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor
    webkitSpeechRecognition?: SpeechRecognitionCtor
  }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

export function ScanCaptureSheet({
  open,
  selectedDate,
  oilStyle,
  customMeasures,
  memory,
  scansUsedToday,
  dailyLimit,
  onClose,
  onOpenManualSearch,
  onScanSuccess,
  onQuotaUpdated,
}: ScanCaptureSheetProps) {
  const [images, setImages] = useState<PreparedScanImage[]>([])
  const [modeHint, setModeHint] = useState<ScanModeHint>('auto')
  const [sharperText, setSharperText] = useState(false)
  const [hint, setHint] = useState('')
  const [preparing, setPreparing] = useState(false)
  const [scanning, setScanning] = useState(false)
  const [stepIdx, setStepIdx] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [listening, setListening] = useState(false)

  const cameraInputRef = useRef<HTMLInputElement | null>(null)
  const galleryInputRef = useRef<HTMLInputElement | null>(null)
  const angleInputRef = useRef<HTMLInputElement | null>(null)
  const imagesRef = useRef<PreparedScanImage[]>([])
  const transferredRef = useRef(false)

  useEffect(() => {
    imagesRef.current = images
  }, [images])

  // Hard cleanup on unmount if images weren't handed off to ReviewSheet
  useEffect(() => {
    return () => {
      if (!transferredRef.current && imagesRef.current.length > 0) {
        releaseScanImages(imagesRef.current)
      }
    }
  }, [])

  // Quiet step animation while scanning
  useEffect(() => {
    if (!scanning) return
    const interval = window.setInterval(() => {
      setStepIdx((prev) => (prev + 1) % SCAN_STEPS.length)
    }, 1150)
    return () => window.clearInterval(interval)
  }, [scanning])

  const speechSupported = Boolean(getSpeechCtor())
  const remaining = Math.max(0, dailyLimit - scansUsedToday)

  const clearAndClose = () => {
    if (!transferredRef.current) {
      releaseScanImages(images)
    }
    setImages([])
    setHint('')
    setError(null)
    setScanning(false)
    transferredRef.current = false
    onClose()
  }

  const handleFilePicked = async (
    event: ChangeEvent<HTMLInputElement>,
    replaceAll: boolean,
  ) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return

    setPreparing(true)
    setError(null)
    try {
      const prepared = await prepareScanImage(file, {
        sharperText:
          sharperText || modeHint === 'nutrition_label' || modeHint === 'diet_chart',
      })
      if (replaceAll) {
        releaseScanImages(images)
        setImages([prepared])
      } else {
        setImages((prev) => [...prev.slice(0, 1), prepared])
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not read image file.',
      )
    } finally {
      setPreparing(false)
    }
  }

  const handleRemoveImage = (index: number) => {
    setImages((prev) => {
      const target = prev[index]
      releaseScanImages([target])
      return prev.filter((_, i) => i !== index)
    })
  }

  const handleVoiceHint = () => {
    const Ctor = getSpeechCtor()
    if (!Ctor || listening) return
    try {
      const recog = new Ctor()
      recog.lang = 'en-IN'
      recog.interimResults = false
      recog.maxAlternatives = 1
      recog.onresult = (ev) => {
        const transcript = ev.results?.[0]?.[0]?.transcript ?? ''
        if (transcript) {
          setHint((prev) => (prev ? `${prev} ${transcript}` : transcript).slice(0, 180))
        }
      }
      recog.onerror = () => setListening(false)
      recog.onend = () => setListening(false)
      setListening(true)
      recog.start()
    } catch {
      setListening(false)
    }
  }

  const handleRunScan = async () => {
    if (images.length === 0 || scanning) return
    if (remaining <= 0) {
      setError('Daily scan limit reached. Try again tomorrow or search manually.')
      return
    }

    setScanning(true)
    setStepIdx(0)
    setError(null)
    try {
      const apiRes = await callScanMealApi({
        localDate: selectedDate || getLocalDateKey(),
        modeHint,
        hint,
        images: images.map((img) => ({
          base64: img.base64,
          mimeType: img.mimeType,
        })),
        oilStyle,
        measures: customMeasures,
        memory,
      })

      onQuotaUpdated(apiRes.quota.count)
      transferredRef.current = true
      const handoff = [...images]
      setImages([])
      setHint('')
      onScanSuccess({
        result: apiRes.scan_result,
        images: handoff,
        quota: apiRes.quota,
      })
    } catch (err) {
      const msg =
        err instanceof ScanApiError || err instanceof Error
          ? err.message
          : 'Unable to scan photo right now.'
      setError(msg)
    } finally {
      setScanning(false)
    }
  }

  const qualityWarnings = images.flatMap((img) => img.quality.warnings)

  return (
    <BottomSheet
      open={open}
      onClose={clearAndClose}
      title="Smart photo scan"
      subtitle="Plate, nutrition label, scale LCD, or diet chart"
    >
      <div className="space-y-4">
        {/* Quota & privacy strip */}
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 py-1 font-medium text-[var(--text-secondary)]">
            <Sparkles className="h-3 w-3 text-[var(--accent-text)]" />
            Auto-detect: {MODE_CHIPS.find((m) => m.id === modeHint)?.label}
          </span>
          <span
            className={`tabular-nums rounded-full px-2.5 py-1 font-medium ${
              remaining > 0
                ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                : 'bg-[var(--warn-soft)] text-[var(--warn)]'
            }`}
          >
            {remaining}/{dailyLimit} scans left today
          </span>
        </div>

        {/* Hidden native file pickers (NO barcode scanner) */}
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => {
            void handleFilePicked(e, true)
          }}
        />
        <input
          ref={galleryInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            void handleFilePicked(e, true)
          }}
        />
        <input
          ref={angleInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => {
            void handleFilePicked(e, false)
          }}
        />

        {/* Preview area with smooth shimmer while scanning */}
        {images.length > 0 ? (
          <div className="relative overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)] p-2.5">
            <div className="grid grid-cols-2 gap-2">
              {images.map((img, idx) => (
                <div
                  key={`${img.width}-${img.bytes}-${idx}`}
                  className={`relative overflow-hidden rounded-xl bg-black/20 ${
                    images.length === 1 ? 'col-span-2 max-h-56' : 'h-40'
                  }`}
                >
                  <img
                    src={img.previewUrl}
                    alt={`Selected meal angle ${idx + 1}`}
                    className={`h-full w-full object-cover transition-all duration-300 ${
                      scanning ? 'scale-[1.02] blur-[3px] opacity-60' : ''
                    }`}
                  />
                  {!scanning && (
                    <button
                      type="button"
                      onClick={() => handleRemoveImage(idx)}
                      aria-label={`Remove photo ${idx + 1}`}
                      className="absolute right-2 top-2 inline-flex h-6 w-6 items-center justify-center rounded-full bg-black/65 text-white"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                  <span className="tabular-nums absolute bottom-2 left-2 rounded-full bg-black/60 px-2 py-0.5 text-[10px] font-medium text-white">
                    {formatBytesCompact(img.bytes)}
                  </span>
                </div>
              ))}

              {images.length === 1 && !scanning && (
                <button
                  type="button"
                  onClick={() => angleInputRef.current?.click()}
                  className="col-span-2 inline-flex items-center justify-center gap-1.5 rounded-xl border border-dashed border-[var(--border-strong)] py-2 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  + Angle (optional 2nd shot for deep katori / thali)
                </button>
              )}
            </div>

            {scanning && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[var(--backdrop)]/45 backdrop-blur-[2px]">
                <Loader2 className="h-6 w-6 animate-spin text-[var(--accent)]" />
                <p className="text-xs font-semibold text-white">
                  {SCAN_STEPS[stepIdx]}
                </p>
              </div>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={preparing}
              onClick={() => cameraInputRef.current?.click()}
              className="theme-transition flex flex-col items-center justify-center gap-2 rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)] py-7 text-center hover:border-[var(--accent)]/50 active:scale-[0.99]"
            >
              <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent-text)]">
                <Camera className="h-5 w-5" />
              </span>
              <span className="text-xs font-semibold text-[var(--text-primary)]">
                Take photo
              </span>
            </button>

            <button
              type="button"
              disabled={preparing}
              onClick={() => galleryInputRef.current?.click()}
              className="theme-transition flex flex-col items-center justify-center gap-2 rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)] py-7 text-center hover:border-[var(--border-strong)] active:scale-[0.99]"
            >
              <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--surface-elevated)] text-[var(--text-primary)]">
                <ImagePlus className="h-5 w-5" />
              </span>
              <span className="text-xs font-semibold text-[var(--text-primary)]">
                Choose photo
              </span>
            </button>
          </div>
        )}

        {preparing && (
          <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent)]" />
            Optimizing photo on device…
          </div>
        )}

        {/* Non-blocking soft quality guard warnings */}
        {qualityWarnings.length > 0 && !scanning && (
          <div className="rounded-2xl border border-[var(--warn)]/30 bg-[var(--warn-soft)] px-3.5 py-2.5 text-[11px] text-[var(--warn)]">
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <div className="space-y-1">
                {Array.from(new Set(qualityWarnings)).map((w) => (
                  <p key={w}>{w}</p>
                ))}
                <button
                  type="button"
                  onClick={() => cameraInputRef.current?.click()}
                  className="font-semibold underline underline-offset-2"
                >
                  Retake photo
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Quick mode override chips */}
        <div className="flex flex-wrap items-center gap-1.5">
          {MODE_CHIPS.map((chip) => (
            <button
              key={chip.id}
              type="button"
              onClick={() => setModeHint(chip.id)}
              className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors ${
                modeHint === chip.id
                  ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                  : 'border border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-secondary)]'
              }`}
            >
              {chip.label}
            </button>
          ))}

          <button
            type="button"
            onClick={() => setSharperText((prev) => !prev)}
            className={`ml-auto rounded-full px-2.5 py-1 text-[10px] font-medium ${
              sharperText
                ? 'bg-[var(--surface-elevated)] text-[var(--text-primary)] border border-[var(--border-strong)]'
                : 'text-[var(--text-muted)]'
            }`}
          >
            Sharper text
          </button>
        </div>

        {/* Optional 1-line hint + optional voice input */}
        <div className="relative flex items-center gap-2">
          <input
            type="text"
            value={hint}
            onChange={(e) => setHint(e.target.value)}
            placeholder="Optional hint (e.g. ghar ki dal, toned doodh)"
            className="min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3.5 py-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
          />
          {speechSupported && (
            <button
              type="button"
              onClick={handleVoiceHint}
              aria-label="Speak hint"
              className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${
                listening
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)] animate-pulse'
                  : 'border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-secondary)]'
              }`}
            >
              <Mic className="h-4 w-4" />
            </button>
          )}
        </div>

        {error && (
          <div
            role="alert"
            className="space-y-2 rounded-2xl border border-[var(--warn)]/30 bg-[var(--warn-soft)] px-3.5 py-3 text-xs text-[var(--warn)]"
          >
            <p>{error}</p>
            <button
              type="button"
              onClick={() => {
                clearAndClose()
                onOpenManualSearch()
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--surface)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--text-primary)]"
            >
              <Search className="h-3 w-3" />
              Search Manually Instead
            </button>
          </div>
        )}

        <p className="text-center text-[10px] text-[var(--text-muted)]">
          Sirf plate/label photo — memory mein process hokar turant clear ho jayegi.
        </p>

        {images.length > 0 && (
          <button
            type="button"
            disabled={scanning || preparing}
            onClick={() => {
              void handleRunScan()
            }}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-3 text-sm font-semibold text-[#062118] transition-all hover:brightness-105 active:scale-[0.99] disabled:opacity-60"
          >
            {scanning ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                {SCAN_STEPS[stepIdx]}
              </>
            ) : qualityWarnings.length > 0 ? (
              'Scan anyway'
            ) : (
              'Analyze photo'
            )}
          </button>
        )}
      </div>
    </BottomSheet>
  )
}
