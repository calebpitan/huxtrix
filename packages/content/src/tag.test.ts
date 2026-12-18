import { describe, expect, test } from 'vitest'

import { TAG_LIMIT, TAG_MAX_LENGTH, isStorableTagSlug, normalizeTag, sameTag } from './tag'

const STARTER_TAGS = [
  'vscode',
  'productivity',
  'shortcuts',
  'git',
  'keyboard',
  'terminal',
  'focus',
  'cooking',
  'diy',
  'maths',
]

/** A letter outside the Basic Multilingual Plane: MATHEMATICAL BOLD SMALL A is folded by NFKC, so
 * use a script letter that NFKC keeps: OLD ITALIC LETTER A (U+10300). Two UTF-16 units. */
const ASTRAL_LETTER = '\u{10300}'

/**
 * The two walks over every code point, U+0000 to U+10FFFF, run in pieces that are each their own
 * test: the whole walk is about 0.8 s here and the CI runner is about 13 times slower. 17 pieces
 * of 0x10000 code points (one plane each) stay near 50 ms here.
 */
const PLANES = Array.from({ length: 0x11 }, (_, plane) => {
  const first = plane * 0x10000
  return [plane, first, first + 0xffff] as const
})

const hex = (cp: number) => `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`

const codePoints = (value: string) => Array.from(value).length

/** mulberry32: a small seeded generator, so the random cases are the same on every run. */
function seeded(seed: number) {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Code points worth mixing: separators, kept punctuation, cased letters, marks, wide forms, and
 * characters whose case mapping or normalization changes their length. */
const POOL = [
  ' ',
  '\t',
  ' ',
  '　',
  '_',
  '-',
  '#',
  '+',
  '.',
  "'",
  '%',
  'a',
  'Z',
  '0',
  '9',
  'É',
  'ß',
  'İ',
  'Σ',
  '́',
  'ẞ',
  'ﬁ',
  'Ｃ',
  '＋',
  '①',
  '½',
  '中',
  '\u{1d400}',
  ASTRAL_LETTER,
  '\u{1f600}',
  'İ',
  'ǅ',
  'Ω',
  'K',
]

function randomString(next: () => number) {
  const length = Math.floor(next() * 60)
  let value = ''
  for (let i = 0; i < length; i++) {
    if (next() < 0.25) {
      value += String.fromCodePoint(Math.floor(next() * 0x30000))
    } else {
      value += POOL[Math.floor(next() * POOL.length)] ?? ''
    }
  }
  return value
}

describe('normalizeTag', () => {
  test.each([
    ['vs code', 'vs-code'],
    ['VS  Code', 'vs-code'],
    ['C++', 'c++'],
    ['C#', 'c#'],
    ['F#', 'f#'],
    ['Node.js', 'node.js'],
    ['.NET', '.net'],
    [' Git ', 'git'],
    ['GIT', 'git'],
    ["rock'n'roll", 'rocknroll'],
    ['#react', 'react'],
    ['##react', 'react'],
    ['#c#', 'c#'],
    ['snake_case', 'snake-case'],
    ['snake case', 'snake-case'],
    ['snake__ _case', 'snake-case'],
    ['-react-', 'react'],
    ['#', ''],
    ['+', ''],
    ['...', ''],
    ['-', ''],
    ['%', ''],
    ['_', ''],
    ['', ''],
    ['   ', ''],
    ['Ｃ＋＋', 'c++'],
    ['Café', 'café'],
    ['ΣΟΦΙΑ', 'σοφια'],
  ])('%j becomes %j', (input, expected) => {
    expect(normalizeTag(input)).toBe(expected)
  })

  test('leaves the ten starter tags as they are', () => {
    for (const tag of STARTER_TAGS) expect(normalizeTag(tag)).toBe(tag)
  })

  test(`cuts at ${TAG_MAX_LENGTH} code points`, () => {
    const tag = normalizeTag('a'.repeat(60))
    expect(tag).toBe('a'.repeat(TAG_MAX_LENGTH))
  })

  test('never splits a letter outside the BMP at the cut', () => {
    const input = 'a'.repeat(TAG_MAX_LENGTH - 1) + ASTRAL_LETTER + 'bbb'
    const tag = normalizeTag(input)

    expect(codePoints(tag)).toBe(TAG_MAX_LENGTH)
    expect(tag.endsWith(ASTRAL_LETTER)).toBe(true)
    expect(tag.length).toBe(TAG_MAX_LENGTH + 1)
  })

  test('a cut that ends on a separator leaves no trailing hyphen', () => {
    const tag = normalizeTag('a'.repeat(TAG_MAX_LENGTH - 1) + ' bcd')
    expect(tag).toBe('a'.repeat(TAG_MAX_LENGTH - 1))
  })

  test('a cut that keeps no letter or digit is empty', () => {
    expect(normalizeTag('+'.repeat(TAG_MAX_LENGTH) + 'a')).toBe('')
  })

  // Each of these runs the rule on all 1,114,112 code points, one plane a test, which is the
  // proof.
  test.each(PLANES)('is idempotent for every code point of plane %i', (_plane, first, last) => {
    const failures: string[] = []
    for (let cp = first; cp <= last; cp++) {
      const value = String.fromCodePoint(cp)
      const once = normalizeTag(value)
      if (normalizeTag(once) !== once) failures.push(hex(cp))
    }
    expect(failures).toEqual([])
  })

  test('is idempotent, and its output is storable, for 5,000 seeded random strings', () => {
    const next = seeded(67)
    const failures: string[] = []
    for (let i = 0; i < 5000; i++) {
      const value = randomString(next)
      const once = normalizeTag(value)
      if (normalizeTag(once) !== once) failures.push(`not idempotent: ${JSON.stringify(value)}`)
      if (once !== '' && !isStorableTagSlug(once)) {
        failures.push(`not storable: ${JSON.stringify(value)} -> ${JSON.stringify(once)}`)
      }
    }
    expect(failures).toEqual([])
  })

  test.each(PLANES)(
    'its output for every code point of plane %i is storable',
    (_plane, first, last) => {
      const failures: string[] = []
      for (let cp = first; cp <= last; cp++) {
        const once = normalizeTag(`a${String.fromCodePoint(cp)}`)
        if (!isStorableTagSlug(once)) failures.push(hex(cp))
      }
      expect(failures).toEqual([])
    },
  )
})

describe('isStorableTagSlug', () => {
  test.each([
    ['git', true],
    ['c++', true],
    ['café', true],
    ['a'.repeat(TAG_MAX_LENGTH), true],
    ['a'.repeat(TAG_MAX_LENGTH - 1) + ASTRAL_LETTER, true],
    ['', false],
    ['Git', false],
    ['vs code', false],
    ['tab\there', false],
    ['a'.repeat(TAG_MAX_LENGTH + 1), false],
  ])('%j is %s', (slug, expected) => {
    expect(isStorableTagSlug(slug)).toBe(expected)
  })
})

describe('sameTag', () => {
  test('matches spellings that differ only in case or surrounding spaces', () => {
    expect(sameTag(' Git ', 'git')).toBe(true)
    expect(sameTag('#React', 'react')).toBe(true)
  })

  test('tells different tags apart', () => {
    expect(sameTag('vs code', 'vscode')).toBe(false)
  })

  test('two spellings with no tag in them are not the same tag', () => {
    expect(sameTag('#', '+')).toBe(false)
  })
})

test('an author may add up to five tags', () => {
  expect(TAG_LIMIT).toBe(5)
})
