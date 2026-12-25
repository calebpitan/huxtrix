import { runInNewContext } from 'node:vm'

import { describe, expect, test } from 'vitest'

import { isBlank } from './blank'

describe('isBlank: text that leaves nothing to read', () => {
  test.each([
    ['nothing', ''],
    ['spaces, a tab, a newline and a no-break space', ' \t\n\u00A0'],
    ['a soft hyphen', '\u00AD'],
    ['a Braille blank', '\u2800'],
    ['a Hangul filler', '\u3164'],
    ['a zero-width space', '\u200B'],
    ['a zero-width joiner, a word joiner and a byte order mark', '\u200D\u2060\uFEFF'],
    ['a variation selector alone', '\uFE0F'],
  ])('%s is blank', (_name, text) => {
    expect(isBlank(text)).toBe(true)
  })

  test.each([
    ['a letter', 'x'],
    ['an emoji with a joiner and a variation selector', '\u2764\uFE0F\u200D\u{1F525}'],
    ['a letter among blanks', '\u200B\u2800x\u3164'],
    ['a dot', '.'],
  ])('%s is not blank', (_name, text) => {
    expect(isBlank(text)).toBe(false)
  })

  test('reads a million blanks, then a letter, within a second', () => {
    // A running regex ignores the test timeout; the context's timeout interrupts it.
    const text = `${'\u2800\u00AD \u200B'.repeat(250_000)}x`
    expect(runInNewContext('isBlank(text)', { isBlank, text }, { timeout: 1_000 })).toBe(false)
  })
})
