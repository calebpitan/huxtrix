const CALENDAR_DATE = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' })

/**
 * A calendar date as a reader sees it on a post, such as "Dec 17, 2026". Always in UTC: the page
 * is rendered on the server, which does not know the reader's time zone, so every reader sees the
 * same text and the server's HTML is never redrawn differently in the browser.
 */
export function formatCalendarDate(date: Date): string {
  return CALENDAR_DATE.format(date)
}
