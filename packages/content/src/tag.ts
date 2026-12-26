/**
 * The tag rule, shared by the tag field in the browser and the API on the server. This module
 * imports nothing, so it runs in both and can move without dragging anything with it.
 */

/** The longest tag, in code points. The database counts the same way (`char_length`). */
export const TAG_MAX_LENGTH = 40

/** The most tags one article may carry. */
export const TAG_LIMIT = 5

const SEPARATORS = /[\s_]+/gu
const DISALLOWED = /[^\p{L}\p{M}\p{N}+#.-]/gu
const HYPHEN_RUNS = /-{2,}/g
const LEADING = /^[#-]+/
const TRAILING_HYPHENS = /-+$/
const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u
const ASCII_UPPER = /[A-Z]/
const ASCII_WHITESPACE = /[ \t\n\v\f\r]/

/**
 * Compatibility-folds and lower-cases until nothing changes. One pass is not always enough: a
 * lower-case mapping can produce a sequence that NFKC composes, and the other way round.
 */
function fold(value: string): string {
  let current = value
  for (let pass = 0; pass < 4; pass++) {
    const next = current.normalize('NFKC').toLowerCase()
    if (next === current) return current
    current = next
  }
  return current
}

function tidy(value: string): string {
  return value.replace(HYPHEN_RUNS, '-').replace(LEADING, '').replace(TRAILING_HYPHENS, '')
}

/**
 * Turns what an author typed into a tag slug, or `''` when it holds no tag.
 *
 * 1. NFKC and lower case, so `Ｃ＋＋` and `C++` are one tag.
 * 2. Whitespace and `_` are separators: each run becomes one `-`.
 * 3. Only letters, marks, digits, `-`, `+`, `#`, and `.` stay.
 * 4. Hyphen runs collapse. A leading `#` (a hashtag) and leading or trailing `-` go. An inner or
 *    trailing `#` stays, as in `c#`.
 * 5. At most {@link TAG_MAX_LENGTH} code points; the cut never splits a surrogate pair.
 * 6. A result with no letter and no digit is `''`.
 *
 * The result is a fixed point: `normalizeTag(normalizeTag(x)) === normalizeTag(x)`.
 */
export function normalizeTag(raw: string): string {
  const cleaned = tidy(fold(raw).trim().replace(SEPARATORS, '-').replace(DISALLOWED, ''))

  const cut = tidy(Array.from(cleaned).slice(0, TAG_MAX_LENGTH).join(''))
  // A cut can leave a sequence that folds again; fold once more so the result is a fixed point.
  const stable = fold(cut)

  return LETTER_OR_DIGIT.test(stable) ? stable : ''
}

/**
 * The JS mirror of the database's `ck_tags_slug_shape`: not empty, no ASCII upper case, no ASCII
 * whitespace, at most {@link TAG_MAX_LENGTH} code points. Deliberately weaker than
 * {@link normalizeTag}, so it holds on every database whatever its locale.
 */
export function isStorableTagSlug(slug: string): boolean {
  return (
    slug !== '' &&
    !ASCII_UPPER.test(slug) &&
    !ASCII_WHITESPACE.test(slug) &&
    Array.from(slug).length <= TAG_MAX_LENGTH
  )
}

/** True when both spellings are the same tag. Two spellings that hold no tag are not. */
export function sameTag(a: string, b: string): boolean {
  const left = normalizeTag(a)
  return left !== '' && left === normalizeTag(b)
}
