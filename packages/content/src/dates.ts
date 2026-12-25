const CALENDAR_DATE = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' })

/**
 * A calendar date as a reader sees it on a post, such as "Dec 17, 2026". Always in UTC: the page
 * is rendered on the server, which does not know the reader's time zone, so every reader sees the
 * same text and the server's HTML is never redrawn differently in the browser.
 */
export function formatCalendarDate(date: Date): string {
  return CALENDAR_DATE.format(date)
}

/** One locale on the server and in the browser, so the two never word a time differently. */
const LOCALE = 'en-US'

const MINUTE_MS = 60_000
const HOUR_MS = 60 * MINUTE_MS
const DAY_MS = 24 * HOUR_MS

const formatters = new Map<string, Intl.DateTimeFormat>()

/** A formatter per zone and style, made once: `Intl.DateTimeFormat` is slow to build. */
function formatter(timeZone: string, style: 'day' | 'month-day' | 'month-day-year' | 'exact') {
  const key = `${timeZone}|${style}`
  let made = formatters.get(key)
  if (!made) {
    const options: Intl.DateTimeFormatOptions =
      style === 'day'
        ? { year: 'numeric', month: 'numeric', day: 'numeric' }
        : style === 'month-day'
          ? { month: 'short', day: 'numeric' }
          : style === 'month-day-year'
            ? { month: 'short', day: 'numeric', year: 'numeric' }
            : { dateStyle: 'medium', timeStyle: 'short' }
    made = new Intl.DateTimeFormat(LOCALE, { ...options, timeZone })
    formatters.set(key, made)
  }
  return made
}

/** The calendar day of `date` in `timeZone`, as whole days since 1970-01-01, and its year. */
function calendarDay(date: Date, timeZone: string): { day: number; year: number } {
  const parts = formatter(timeZone, 'day').formatToParts(date)
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((p) => p.type === type)?.value)
  const year = part('year')
  return { day: Date.UTC(year, part('month') - 1, part('day')) / DAY_MS, year }
}

function plural(n: number, unit: string) {
  return `${n} ${unit}${n === 1 ? '' : 's'}`
}

/**
 * When a draft was last edited, as its row says it: "Edited just now", "Edited 5 minutes ago",
 * "Edited 2 hours ago", "Edited yesterday", "Edited 3 days ago", then "Edited Dec 3" (this year)
 * or "Edited Dec 3, 2025". Minutes and hours count elapsed time; yesterday and days count calendar
 * days in `timeZone`. A time ahead of `now` (another clock) is "just now".
 */
export function formatEdited(updatedAt: Date, now: Date, timeZone: string): string {
  const elapsed = now.getTime() - updatedAt.getTime()
  if (elapsed < MINUTE_MS) return 'Edited just now'
  if (elapsed < HOUR_MS) return `Edited ${plural(Math.floor(elapsed / MINUTE_MS), 'minute')} ago`
  if (elapsed < DAY_MS) return `Edited ${plural(Math.floor(elapsed / HOUR_MS), 'hour')} ago`

  const then = calendarDay(updatedAt, timeZone)
  const today = calendarDay(now, timeZone)
  const days = today.day - then.day
  if (days <= 1) return 'Edited yesterday'
  if (days <= 6) return `Edited ${days} days ago`
  const style = then.year === today.year ? 'month-day' : 'month-day-year'
  return `Edited ${formatter(timeZone, style).format(updatedAt)}`
}

/** The exact time, for a row's tooltip: "Dec 17, 2026, 3:04 PM" in `timeZone`. */
export function formatExactTime(date: Date, timeZone: string): string {
  return formatter(timeZone, 'exact').format(date)
}
