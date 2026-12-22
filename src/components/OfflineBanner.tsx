import { WifiOff } from 'lucide-react'
import { useEffect, useState } from 'react'

export function OfflineBanner() {
  const [offline, setOffline] = useState(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false,
  )

  useEffect(() => {
    const handleOnline = () => setOffline(false)
    const handleOffline = () => setOffline(true)
    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
    }
  }, [])

  if (!offline) return null

  return (
    <div
      role="status"
      aria-live="polite"
      className="mb-3 flex items-center gap-2 rounded-2xl border border-[var(--warn)]/30 bg-[var(--warn-soft)] px-3.5 py-2 text-[11px] font-medium text-[var(--warn)]"
    >
      <WifiOff className="h-3.5 w-3.5 shrink-0" />
      <span>Offline — saves &amp; photo scans will need internet.</span>
    </div>
  )
}
