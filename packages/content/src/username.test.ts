import { describe, expect, test } from 'vitest'

import { USERNAME_MAX_LENGTH, USERNAME_PATTERN, isValidUsername } from './username'

/** The rule before #85. Kept here only to show the new pattern accepts the same strings. */
const OLD_PATTERN = /^[A-Za-z]+(?:[_.]?[A-Za-z0-9]+)*$/

/** A letter, a capital, a digit, both separators, and two characters a username never holds. */
const ALPHABET = ['a', 'B', '7', '_', '.', '!', '-']

function* strings(maxLength: number): Generator<string> {
  let layer = ['']
  for (let length = 1; length <= maxLength; length++) {
    const next: string[] = []
    for (const prefix of layer) {
      for (const char of ALPHABET) {
        const value = prefix + char
        next.push(value)
        yield value
      }
    }
    layer = next
  }
}

describe('USERNAME_PATTERN', () => {
  test('accepts exactly what the old pattern accepted, for every string up to six characters', () => {
    let checked = 0
    for (const value of strings(6)) {
      checked++
      if (USERNAME_PATTERN.test(value) !== OLD_PATTERN.test(value)) {
        expect.fail(`the patterns disagree on ${JSON.stringify(value)}`)
      }
    }
    expect(checked).toBe(137_256)
  })

  test('rejects a near miss of 100,000 characters in one pass', () => {
    // With the old pattern this never finishes: it splits the run of letters every possible way.
    expect(USERNAME_PATTERN.test(`${'a'.repeat(100_000)}!`)).toBe(false)
    expect(USERNAME_PATTERN.test(`${'a1.'.repeat(33_333)}!`)).toBe(false)
  })
})

describe('isValidUsername', () => {
  test.each(['ada', 'Ada', 'ada_lovelace', 'ada.l', 'a1', 'A'])('accepts %s', (value) => {
    expect(isValidUsername(value)).toBe(true)
  })

  test.each(['', '1ada', '_ada', 'ada_', 'ada..l', 'ada__l', '@ada', 'ada-l', 'ada l', 'adá'])(
    'refuses %j',
    (value) => {
      expect(isValidUsername(value)).toBe(false)
    },
  )

  test('accepts the maximum length and refuses one more', () => {
    expect(isValidUsername('a'.repeat(USERNAME_MAX_LENGTH))).toBe(true)
    expect(isValidUsername('a'.repeat(USERNAME_MAX_LENGTH + 1))).toBe(false)
  })

  test('refuses a 100,000-character input', () => {
    expect(isValidUsername('a'.repeat(100_000))).toBe(false)
    expect(isValidUsername(`${'a'.repeat(100_000)}!`)).toBe(false)
  })
})
