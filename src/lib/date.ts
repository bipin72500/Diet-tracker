/**
 * Local-timezone date helpers for PlateLog.
 *
 * IMPORTANT: Never use `toISOString().split('T')[0]` anywhere in the app,
 * because converting to UTC shifts the calendar day around IST midnight.
 */

const pad2 = (value: number): string => String(value).padStart(2, '0')

/** Returns YYYY-MM-DD in the user's local timezone. */
export function getLocalDateKey(date: Date = new Date()): string {
  const year = date.getFullYear()
  const month = pad2(date.getMonth() + 1)
  const day = pad2(date.getDate())
  return `${year}-${month}-${day}`
}

/** Parses a local YYYY-MM-DD key into a Date anchored at local noon (DST-safe). */
export function parseLocalDateKey(dateKey: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey)
  if (!match) {
    throw new Error(`Invalid local date key: "${dateKey}"`)
  }
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  return new Date(year, month - 1, day, 12, 0, 0, 0)
}

/** Shifts a YYYY-MM-DD key by `deltaDays` in local timezone. */
export function shiftDateKey(dateKey: string, deltaDays: number): string {
  const date = parseLocalDateKey(dateKey)
  date.setDate(date.getDate() + deltaDays)
  return getLocalDateKey(date)
}

/**
 * Returns the last `count` YYYY-MM-DD keys ending on `endDateKey`
 * (inclusive), ordered oldest -> newest.
 */
export function getLastNDaysKeys(
  count: number,
  endDateKey: string = getLocalDateKey(),
): string[] {
  if (count <= 0) return []
  const keys: string[] = []
  for (let i = count - 1; i >= 0; i -= 1) {
    keys.push(shiftDateKey(endDateKey, -i))
  }
  return keys
}

/** Friendly single-letter weekday label (e.g. "M", "T", "W"). */
export function getWeekdayInitial(dateKey: string): string {
  const date = parseLocalDateKey(dateKey)
  return date.toLocaleDateString(undefined, { weekday: 'narrow' })
}

/** Friendly short weekday label (e.g. "Mon", "Tue"). */
export function getWeekdayShort(dateKey: string): string {
  const date = parseLocalDateKey(dateKey)
  return date.toLocaleDateString(undefined, { weekday: 'short' })
}

/** Friendly day-of-month number (e.g. 22). */
export function getDayNumber(dateKey: string): number {
  return parseLocalDateKey(dateKey).getDate()
}

/** Friendly display heading like "Today · Tue, 22 Dec" or "Mon, 21 Dec". */
export function formatFriendlyDate(
  dateKey: string,
  todayKey: string = getLocalDateKey(),
): string {
  const date = parseLocalDateKey(dateKey)
  const formatted = date.toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  })
  if (dateKey === todayKey) {
    return `Today · ${formatted}`
  }
  if (dateKey === shiftDateKey(todayKey, -1)) {
    return `Yesterday · ${formatted}`
  }
  if (dateKey === shiftDateKey(todayKey, 1)) {
    return `Tomorrow · ${formatted}`
  }
  return formatted
}
