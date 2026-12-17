import { describe, expect, test } from 'vitest'

import { CODE_LANGUAGES, isHighlightedCodeLanguage } from './code-languages'
import { formatCalendarDate } from './dates'
import { readingMinutes } from './reading'

describe('readingMinutes', () => {
  test.each([
    [0, null],
    [-5, null],
    [Number.NaN, null],
    [1, 1],
    [199, 1],
    [200, 1],
    [301, 2],
    [1_000, 5],
  ])('%d words read in %j minutes', (words, minutes) => {
    expect(readingMinutes(words)).toBe(minutes)
  })
})

describe('formatCalendarDate', () => {
  test('is the UTC calendar date, whatever the hour', () => {
    expect(formatCalendarDate(new Date('2026-12-17T00:00:00.000Z'))).toBe('Dec 17, 2026')
    expect(formatCalendarDate(new Date('2026-12-17T23:59:59.999Z'))).toBe('Dec 17, 2026')
  })
})

describe('isHighlightedCodeLanguage', () => {
  test('is every value the picker offers, except auto and plaintext', () => {
    const offered = CODE_LANGUAGES.map((language) => language.value)
    expect(offered).toContain('haskell')
    expect(offered).toContain('elixir')
    for (const value of offered) {
      expect(isHighlightedCodeLanguage(value)).toBe(value !== 'auto' && value !== 'plaintext')
    }
  })

  test.each(['auto', 'plaintext', 'brainfuck', '', 1, null])('refuses %j', (value) => {
    expect(isHighlightedCodeLanguage(value)).toBe(false)
  })
})
