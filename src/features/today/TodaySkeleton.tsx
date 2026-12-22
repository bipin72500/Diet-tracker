export function TodaySkeleton() {
  return (
    <div className="animate-pulse space-y-4" aria-label="Loading daily log">
      {/* Hero balance card skeleton */}
      <div className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5">
        <div className="flex flex-col items-center gap-4">
          <div className="h-[164px] w-[164px] rounded-full bg-[var(--surface-elevated)]" />
          <div className="grid w-full grid-cols-2 gap-3">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="space-y-1.5">
                <div className="h-3 w-20 rounded bg-[var(--surface-elevated)]" />
                <div className="h-1.5 w-full rounded-full bg-[var(--surface-elevated)]" />
              </div>
            ))}
          </div>
          <div className="h-9 w-full rounded-2xl bg-[var(--surface-elevated)]" />
        </div>
      </div>

      {/* Meal cards skeleton */}
      {[0, 1, 2].map((i) => (
        <div
          key={i}
          className="h-16 rounded-3xl border border-[var(--border)] bg-[var(--surface)]"
        />
      ))}
    </div>
  )
}
