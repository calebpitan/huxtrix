import { SLUG_MAX_LENGTH } from './limits'

/**
 * An article's slug: `<base>-<suffix>`. The base is the title in ASCII, the suffix 8 random
 * characters. The suffix makes the slug unique for its author with odds of 1 in 2^40 a pair, and
 * its hyphen keeps a slug from ever reading as a post id (whose alphabet has none) or as one of
 * the app's own pages under `/<username>/` (none ends in a hyphen and 8 suffix characters; a test
 * in the app walks them).
 */

/** Crockford's base 32 in lower case: no `i`, `l`, `o` or `u`, so a slug read aloud stays one. */
export const SLUG_SUFFIX_ALPHABET = '0123456789abcdefghjkmnpqrstvwxyz'

/** Characters of the suffix: 5 bits each, 40 bits in all. */
export const SLUG_SUFFIX_LENGTH = 8

/** The longest base: room for the hyphen and the suffix within {@link SLUG_MAX_LENGTH}. */
export const SLUG_BASE_MAX_LENGTH = SLUG_MAX_LENGTH - 1 - SLUG_SUFFIX_LENGTH

/** The base of a title that holds nothing a slug can keep: only emoji, CJK, Arabic, and so on. */
export const SLUG_FALLBACK_BASE = 'post'

/**
 * Letters that are their own letter, not a letter with a mark, so NFKD leaves them as they are and
 * the strip below would drop them. Each becomes the spelling its language writes without it.
 */
const FOLDS: Readonly<Record<string, string>> = {
  ß: 'ss',
  æ: 'ae',
  œ: 'oe',
  ø: 'o',
  đ: 'd',
  ł: 'l',
  þ: 'th',
  ð: 'd',
  ı: 'i',
}

const FOLDED = /[ßæœøđłþðı]/gu
const MARKS = /\p{M}+/gu
const NOT_KEPT = /[^a-z0-9]+/g
const EDGE_HYPHENS = /^-|-$/g
const GENERATED = new RegExp(`-[${SLUG_SUFFIX_ALPHABET}]{${SLUG_SUFFIX_LENGTH}}$`)

/**
 * A title's slug base: lower case, the letters above folded, NFKD with every mark dropped, each
 * run of anything outside `a-z0-9` one `-`, no hyphen at either end. Over
 * {@link SLUG_BASE_MAX_LENGTH} characters it is cut at the last hyphen that fits, or at the length
 * when there is none. Empty, it is {@link SLUG_FALLBACK_BASE}.
 */
export function slugBase(title: string): string {
  const ascii = title
    .toLowerCase()
    .replace(FOLDED, (letter) => FOLDS[letter] ?? letter)
    .normalize('NFKD')
    .replace(MARKS, '')
    // NFKD can make upper case: `Ⅻ` is `XII`.
    .toLowerCase()
  const base = ascii.replace(NOT_KEPT, '-').replace(EDGE_HYPHENS, '')

  let cut = base
  if (base.length > SLUG_BASE_MAX_LENGTH) {
    cut = base.slice(0, SLUG_BASE_MAX_LENGTH)
    // A cut that lands between two words keeps them whole; one inside a word goes back a word.
    if (base[SLUG_BASE_MAX_LENGTH] !== '-') {
      const hyphen = cut.lastIndexOf('-')
      if (hyphen > 0) cut = cut.slice(0, hyphen)
    }
    cut = cut.replace(EDGE_HYPHENS, '')
  }
  return cut === '' ? SLUG_FALLBACK_BASE : cut
}

/** A suffix of {@link SLUG_SUFFIX_LENGTH} characters from 5 random bytes. */
export function slugSuffix(bytes: Uint8Array = crypto.getRandomValues(new Uint8Array(5))): string {
  let bits = 0
  let held = 0
  let suffix = ''
  for (const byte of bytes) {
    bits = (bits << 8) | byte
    held += 8
    while (held >= 5 && suffix.length < SLUG_SUFFIX_LENGTH) {
      held -= 5
      suffix += SLUG_SUFFIX_ALPHABET[(bits >> held) & 31]
    }
    bits &= (1 << held) - 1
  }
  if (suffix.length !== SLUG_SUFFIX_LENGTH) throw new RangeError('slugSuffix needs 5 bytes')
  return suffix
}

/** A new slug for an article with this title. Each call draws a new suffix. */
export function articleSlug(title: string, suffix: string = slugSuffix()): string {
  return `${slugBase(title)}-${suffix}`
}

/** True when `segment` ends as every generated slug does: a hyphen and a suffix. */
export function isGeneratedSlugShape(segment: string): boolean {
  return GENERATED.test(segment)
}
