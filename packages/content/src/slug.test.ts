import { runInNewContext } from 'node:vm'

import { describe, expect, test } from 'vitest'

import { SLUG_MAX_LENGTH, isValidSlug } from './limits'
import {
  SLUG_BASE_MAX_LENGTH,
  SLUG_SUFFIX_ALPHABET,
  articleSlug,
  isGeneratedSlugShape,
  slugBase,
  slugSuffix,
} from './slug'

describe('slugBase', () => {
  test.each([
    ['plain English', 'Hello, World!', 'hello-world'],
    ['German', 'Größe und Maße: Über Straßen', 'grosse-und-masse-uber-strassen'],
    ['German capital sharp s', 'GROẞE', 'grosse'],
    ['French', 'L’œuvre d’Éloïse à Noël', 'l-oeuvre-d-eloise-a-noel'],
    ['French, Æ', 'Æsir et cætera', 'aesir-et-caetera'],
    ['Polish', 'Łódź i Gdańsk', 'lodz-i-gdansk'],
    ['Turkish', 'Işık ve İstanbul', 'isik-ve-istanbul'],
    ['Vietnamese', 'Đà Nẵng và Hà Nội', 'da-nang-va-ha-noi'],
    ['Danish', 'Søren Kierkegaard', 'soren-kierkegaard'],
    ['Icelandic', 'Þórður og Davíð', 'thordur-og-david'],
    ['a mixed emoji title', '🚀 Launch day! 🎉 v2.0', 'launch-day-v2-0'],
    ['an all-CJK title', '日本語のタイトル', 'post'],
    ['CJK with full-width digits', '２０２６年の計画', '2026'],
    ['Arabic', 'مرحبا بالعالم', 'post'],
    ['emoji only', '👨‍👩‍👧‍👦🇳🇬', 'post'],
    ['nothing', '', 'post'],
    ['punctuation only', '— … ¿? —', 'post'],
    ['a compatibility numeral', 'Chapter Ⅻ', 'chapter-xii'],
    ['a ligature', 'ﬁnal ﬂight', 'final-flight'],
    ['hyphens and spaces', '  --a  --  b--  ', 'a-b'],
  ])('%s: %j is %j', (_name, title, base) => {
    expect(slugBase(title)).toBe(base)
  })

  test('a long title is cut at the last word that fits', () => {
    expect(slugBase('word '.repeat(30))).toBe(Array.from({ length: 22 }, () => 'word').join('-'))
  })

  test('a cut that lands between two words keeps the last of them', () => {
    expect(slugBase(`${'a'.repeat(SLUG_BASE_MAX_LENGTH)} b`)).toBe('a'.repeat(SLUG_BASE_MAX_LENGTH))
  })

  test('one long word is cut at the length', () => {
    expect(slugBase('a'.repeat(200))).toBe('a'.repeat(SLUG_BASE_MAX_LENGTH))
  })
})

describe('slugSuffix', () => {
  test.each([
    [[0, 0, 0, 0, 0], '00000000'],
    [[255, 255, 255, 255, 255], 'zzzzzzzz'],
    [[0x08, 0x42, 0x10, 0x84, 0x21], '11111111'],
  ])('bytes %j are %j', (bytes, suffix) => {
    expect(slugSuffix(Uint8Array.from(bytes))).toBe(suffix)
  })

  test('a random suffix is 8 characters of the alphabet, and two differ', () => {
    const first = slugSuffix()
    expect(first).toMatch(new RegExp(`^[${SLUG_SUFFIX_ALPHABET}]{8}$`))
    expect(slugSuffix()).not.toBe(first)
  })

  test('the alphabet is 32 characters with no i, l, o or u', () => {
    expect(new Set(SLUG_SUFFIX_ALPHABET).size).toBe(32)
    expect(SLUG_SUFFIX_ALPHABET).not.toMatch(/[ilou]/)
  })

  test('fewer than 5 bytes is an error', () => {
    expect(() => slugSuffix(new Uint8Array(4))).toThrow(RangeError)
  })
})

describe('articleSlug', () => {
  test.each([
    'Hello, World!',
    '日本語のタイトル',
    'word '.repeat(30),
    'a'.repeat(500),
    '🚀',
    'L’œuvre d’Éloïse à Noël',
  ])('%j gives a slug the database accepts, in the generated shape', (title) => {
    const slug = articleSlug(title)
    expect(isValidSlug(slug)).toBe(true)
    expect(isGeneratedSlugShape(slug)).toBe(true)
    expect(slug.length).toBeLessThanOrEqual(SLUG_MAX_LENGTH)
  })

  test('the longest base and its suffix are exactly the longest slug', () => {
    expect(articleSlug('a'.repeat(500), 'abcdefgh')).toHaveLength(SLUG_MAX_LENGTH)
  })

  test('always holds a hyphen, which no post id has', () => {
    expect(articleSlug('', '00000000')).toBe('post-00000000')
  })
})

describe('isGeneratedSlugShape', () => {
  test.each([
    ['post-00000000', true],
    ['a-b-zzzzzzzz', true],
    ['edit', false],
    ['post-0000000', false],
    ['post-0000000i', false],
    ['post00000000', false],
    ['-00000000x', false],
  ])('%j is %s', (segment, shaped) => {
    expect(isGeneratedSlugShape(segment)).toBe(shaped)
  })
})

describe('the patterns that run on a title', () => {
  // A running regex ignores the test timeout; the context's timeout interrupts it, so a pattern
  // that backtracks fails here by name instead of hanging the run.
  const within = (code: string, context: Record<string, unknown>): unknown =>
    runInNewContext(code, context, { timeout: 1_000 })

  test.each([
    ['a million spaces, then a mark', `${' '.repeat(1_000_000)}!`],
    ['half a million hyphens and letters', 'a-'.repeat(500_000)],
    ['a letter with a million marks', `e${'́'.repeat(1_000_000)}`],
    ['half a million sharp s', 'ß'.repeat(500_000)],
    ['a million hyphens', '-'.repeat(1_000_000)],
  ])('slugBase reads %s within a second', (_name, title) => {
    expect(typeof within('slugBase(title)', { slugBase, title })).toBe('string')
  })

  test.each([
    ['a million suffix characters', '0'.repeat(1_000_000)],
    ['hyphens and suffix characters, one short at the end', `${'-0000000'.repeat(125_000)}!`],
  ])('isGeneratedSlugShape reads %s within a second', (_name, segment) => {
    expect(within('isGeneratedSlugShape(segment)', { isGeneratedSlugShape, segment })).toBe(false)
  })

  test('isValidSlug reads a near miss of a million characters within a second', () => {
    const slug = `${'a-'.repeat(500_000)}-`
    expect(within('isValidSlug(slug)', { isValidSlug, slug })).toBe(false)
  })
})
