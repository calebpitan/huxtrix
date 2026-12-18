import { describe, expect, test } from 'vitest'

import { formatEdited, formatExactTime } from './dates'

// A fixed clock: Thursday Dec 17, 2026, 15:00 in New York (20:00 UTC).
const now = new Date('2026-12-17T20:00:00Z')
const NY = 'America/New_York'
const ago = (ms: number) => new Date(now.getTime() - ms)
const MIN = 60_000
const HOUR = 60 * MIN

describe('formatEdited, the wording table', () => {
  test.for([
    ['the same instant', ago(0), 'Edited just now'],
    ['59 seconds', ago(59_000), 'Edited just now'],
    ['ahead of the clock', ago(-5 * MIN), 'Edited just now'],
    ['1 minute', ago(MIN), 'Edited 1 minute ago'],
    ['59 minutes', ago(59 * MIN + 59_000), 'Edited 59 minutes ago'],
    ['1 hour', ago(HOUR), 'Edited 1 hour ago'],
    ['23 hours', ago(23 * HOUR + 59 * MIN), 'Edited 23 hours ago'],
    ['24 hours, the day before', ago(24 * HOUR), 'Edited yesterday'],
    ['2 calendar days', new Date('2026-12-15T23:00:00Z'), 'Edited 2 days ago'],
    ['6 calendar days', new Date('2026-12-11T17:00:00Z'), 'Edited 6 days ago'],
    ['7 calendar days', new Date('2026-12-10T17:00:00Z'), 'Edited Dec 10'],
    ['last year', new Date('2025-12-03T17:00:00Z'), 'Edited Dec 3, 2025'],
  ] as const)('%s', ([, updatedAt, words]) => {
    expect(formatEdited(updatedAt, now, NY)).toBe(words)
  })

  test('days count calendar days in the zone, not 24-hour blocks', () => {
    // 25 hours before 00:30 on the 17th in New York is 23:30 on the 15th: two calendar days.
    const justAfterMidnight = new Date('2026-12-17T05:30:00Z')
    const updatedAt = new Date(justAfterMidnight.getTime() - 25 * HOUR)
    expect(formatEdited(updatedAt, justAfterMidnight, NY)).toBe('Edited 2 days ago')
    expect(formatEdited(updatedAt, justAfterMidnight, 'UTC')).toBe('Edited yesterday')
  })

  test('the date is the calendar date in the zone', () => {
    const lateEvening = new Date('2026-12-04T03:00:00Z') // Dec 3, 22:00 in New York
    expect(formatEdited(lateEvening, now, NY)).toBe('Edited Dec 3')
    expect(formatEdited(lateEvening, now, 'UTC')).toBe('Edited Dec 4')
  })
})

test('formatExactTime is the date and time in the zone, in one locale', () => {
  expect(formatExactTime(now, NY)).toBe('Dec 17, 2026, 3:00 PM')
  expect(formatExactTime(now, 'UTC')).toBe('Dec 17, 2026, 8:00 PM')
})
