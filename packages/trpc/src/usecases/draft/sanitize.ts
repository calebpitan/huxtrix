import { DRAFT_BODY_MAX_BYTES, DRAFT_BODY_MAX_DEPTH } from '@hux/content'
import type { BodyNode } from '@hux/datasource'

// What an author types or pastes, made storable. Postgres refuses a NUL in text (22021) and in
// jsonb (22P05), and a lone surrogate in jsonb (22P02); in a text column it silently turns a lone
// surrogate into U+FFFD. Cleaning first means a save never fails on either.

const NUL = '\u0000'
const SURROGATE = /[\uD800-\uDFFF]/
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g

/**
 * `text` without NULs, and with every unpaired surrogate replaced by U+FFFD, so an emoji cut in
 * half becomes one replacement character rather than a refused save. Pairs are kept. Allocates only
 * when something changes.
 */
export function cleanText(text: string): string {
  const hasNul = text.includes(NUL)
  if (!hasNul && !SURROGATE.test(text)) return text
  return (hasNul ? text.replaceAll(NUL, '') : text).replace(LONE_SURROGATE, '\uFFFD')
}

/** The length of `text` in code points, as Postgres's `char_length` counts it. */
export function codePointLength(text: string): number {
  let length = 0
  for (const _ of text) length++
  return length
}

/**
 * The most values a body may hold. Every JSON value takes at least two bytes with its separator
 * (`0,`), so a body within {@link DRAFT_BODY_MAX_BYTES} never holds more; a body that does is too
 * large whatever it measures, and the walk stops there rather than copying it all first.
 */
export const DRAFT_BODY_MAX_VALUES = Math.floor(DRAFT_BODY_MAX_BYTES / 2)

export type CleanBodyResult =
  | { ok: true; body: BodyNode[] }
  | { ok: false; refusal: 'too-deep' | 'too-large' | 'invalid' }

type Container = unknown[] | Record<string, unknown>

function isPlainObject(value: object): value is Record<string, unknown> {
  const prototype: unknown = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

/**
 * A copy of `body` that Postgres stores as it is, or why it cannot be saved.
 *
 * - Only JSON values: null, booleans, finite numbers, strings, arrays and plain objects. Anything
 *   else (a date, a map, a set, a bigint, `undefined`, `NaN`, a class instance) is `invalid`: the
 *   editor never sends one, and sending it again would not help.
 * - Every string and every object key is cleaned with {@link cleanText}. When two keys clean to the
 *   same key, the later one's value wins.
 * - A `__proto__` key is dropped, at any depth. `constructor` and `prototype` are ordinary keys.
 * - Deeper than {@link DRAFT_BODY_MAX_DEPTH} (the body's own array is level 1) is `too-deep`.
 * - More than {@link DRAFT_BODY_MAX_VALUES} values, or more than {@link DRAFT_BODY_MAX_BYTES} UTF-8
 *   bytes as JSON, is `too-large`.
 *
 * Iterative, so no depth overflows the stack. Every object in the copy is new: nothing in it is
 * shared with `body`, so a repeated or cyclic reference cannot make it larger than the values
 * counted.
 */
export function cleanBody(body: readonly unknown[]): CleanBodyResult {
  const root: unknown[] = []
  // Each entry: a source container, the copy to fill, and the copy's depth.
  const stack: [Container, Container, number][] = [[body as unknown[], root, 1]]
  let values = 1

  while (stack.length > 0) {
    const next = stack.pop()
    if (next === undefined) break
    const [source, target, depth] = next

    // Each entry with the key it is copied under: an object's keys cleaned, an array's indexes.
    const entries: [string | number, unknown][] = Array.isArray(source)
      ? // A hole reads as undefined, which is refused below.
        Array.from(source, (value, index): [number, unknown] => [index, value])
      : Object.entries(source).map(([key, value]): [string, unknown] => [cleanText(key), value])

    for (const [key, value] of entries) {
      // `__proto__`, as sent or once cleaned, is dropped with its value, never walked.
      if (key === '__proto__') continue
      values++
      if (values > DRAFT_BODY_MAX_VALUES) return { ok: false, refusal: 'too-large' }

      let copy: unknown
      if (value === null || typeof value === 'boolean') {
        copy = value
      } else if (typeof value === 'string') {
        copy = cleanText(value)
      } else if (typeof value === 'number') {
        if (!Number.isFinite(value)) return { ok: false, refusal: 'invalid' }
        copy = value
      } else if (typeof value === 'object' && (Array.isArray(value) || isPlainObject(value))) {
        if (depth + 1 > DRAFT_BODY_MAX_DEPTH) return { ok: false, refusal: 'too-deep' }
        const child: Container = Array.isArray(value) ? [] : {}
        stack.push([value, child, depth + 1])
        copy = child
      } else {
        return { ok: false, refusal: 'invalid' }
      }

      if (Array.isArray(target)) target.push(copy)
      else target[key] = copy
    }
  }

  for (const node of root) {
    if (typeof node !== 'object' || node === null || Array.isArray(node)) {
      return { ok: false, refusal: 'invalid' }
    }
  }

  if (Buffer.byteLength(JSON.stringify(root), 'utf8') > DRAFT_BODY_MAX_BYTES) {
    return { ok: false, refusal: 'too-large' }
  }

  return { ok: true, body: root as BodyNode[] }
}
