import { DRAFT_BODY_MAX_BYTES, DRAFT_BODY_MAX_DEPTH } from '@hux/content'

import { describe, expect, test } from 'vitest'

import { DRAFT_BODY_MAX_VALUES, cleanBody, cleanText, codePointLength } from './sanitize'

const HIGH = '\uD83D'
const LOW = '\uDE00'
const EMOJI = `${HIGH}${LOW}`

/** A body whose first node nests `depth` levels in all, the body's own array counted. */
function nestedBody(depth: number): unknown[] {
  let value: unknown = {}
  for (let level = 2; level < depth; level++) value = { c: value }
  return [value]
}

describe('cleanText', () => {
  test.for([
    ['a NUL', 'a\u0000b', 'ab'],
    ['a lone high surrogate at the end', `ok${HIGH}`, 'ok\uFFFD'],
    ['a lone low surrogate at the start', `${LOW}ok`, '\uFFFDok'],
    ['a lone surrogate in the middle', `a${HIGH}b`, 'a\uFFFDb'],
    ['a pair', `a${EMOJI}b`, `a${EMOJI}b`],
    ['plain text', 'Hello', 'Hello'],
  ] as const)('cleans %s', ([, raw, clean]) => {
    expect(cleanText(raw)).toBe(clean)
  })

  test('returns the same string when nothing needs cleaning', () => {
    const text = 'x'.repeat(1000)
    expect(cleanText(text)).toBe(text)
  })

  test('counts code points as char_length does', () => {
    expect(codePointLength(EMOJI.repeat(5))).toBe(5)
    expect(codePointLength(`${EMOJI}${HIGH}`)).toBe(2)
  })
})

describe('cleanBody', () => {
  test('cleans every string and key, at any depth, and keeps the shape', () => {
    const body = [
      { type: 'p', ['k\u0000ey']: [{ text: `a\u0000${HIGH}` }], n: 1, b: true, z: null },
    ]

    const result = cleanBody(body)

    expect(result).toEqual({
      ok: true,
      body: [{ type: 'p', key: [{ text: 'a\uFFFD' }], n: 1, b: true, z: null }],
    })
  })

  test('drops a __proto__ key at depth 1 and deeper; keeps constructor and prototype', () => {
    const body = JSON.parse(
      '[{"__proto__":{"x":1},"constructor":"c","children":[{"__proto__":{"y":1},"prototype":"p"}]}]',
    ) as unknown[]

    const result = cleanBody(body)

    expect(result).toEqual({
      ok: true,
      body: [{ constructor: 'c', children: [{ prototype: 'p' }] }],
    })
    if (!result.ok) throw new Error('expected a body')
    const [node] = result.body
    expect(Object.getPrototypeOf(node)).toBe(Object.prototype)
    expect(Object.keys(node ?? {})).toEqual(['constructor', 'children'])
    expect(Object.prototype).not.toHaveProperty('x')
    expect(Object.prototype).not.toHaveProperty('y')
  })

  test('drops a key that only cleans to __proto__', () => {
    const result = cleanBody([{ '__pro\u0000to__': { x: 1 }, a: 1 }])
    expect(result).toEqual({ ok: true, body: [{ a: 1 }] })
    if (!result.ok) throw new Error('expected a body')
    expect(Object.getPrototypeOf(result.body[0])).toBe(Object.prototype)
  })

  test('when two keys clean to the same key, the later one wins', () => {
    expect(cleanBody([{ a: 1, 'a\u0000': 2 }])).toEqual({ ok: true, body: [{ a: 2 }] })
  })

  test.for([
    ['a Date', new Date()],
    ['a Map', new Map()],
    ['a Set', new Set()],
    ['a bigint', 1n],
    ['undefined', undefined],
    ['NaN', Number.NaN],
    ['Infinity', Number.POSITIVE_INFINITY],
    ['a class instance', new (class Thing {})()],
    ['an object with another prototype', Object.create({ inherited: 1 }) as object],
    ['a function', () => 1],
  ] as const)('refuses %s anywhere as invalid', ([, value]) => {
    expect(cleanBody([{ value }])).toEqual({ ok: false, refusal: 'invalid' })
    expect(cleanBody([{ children: [{ value }] }])).toEqual({ ok: false, refusal: 'invalid' })
  })

  test('refuses a body node that is not an object', () => {
    expect(cleanBody(['text'])).toEqual({ ok: false, refusal: 'invalid' })
  })

  test(`accepts depth ${DRAFT_BODY_MAX_DEPTH} and refuses one more`, () => {
    expect(cleanBody(nestedBody(DRAFT_BODY_MAX_DEPTH)).ok).toBe(true)
    expect(cleanBody(nestedBody(DRAFT_BODY_MAX_DEPTH + 1))).toEqual({
      ok: false,
      refusal: 'too-deep',
    })
  })

  test('walks 100,000 levels without overflowing the stack', () => {
    expect(cleanBody(nestedBody(100_000))).toEqual({ ok: false, refusal: 'too-deep' })
  })

  test(`accepts exactly ${DRAFT_BODY_MAX_BYTES} bytes and refuses one more, counting UTF-8`, () => {
    // `[{"t":""}]` is 10 bytes; é is 2 bytes in UTF-8.
    const fill = (bytes: number) => [
      { t: `${'é'.repeat(Math.floor(bytes / 2))}${'a'.repeat(bytes % 2)}` },
    ]
    expect(cleanBody(fill(DRAFT_BODY_MAX_BYTES - 10)).ok).toBe(true)
    expect(cleanBody(fill(DRAFT_BODY_MAX_BYTES - 9))).toEqual({ ok: false, refusal: 'too-large' })
  })

  test('stops at the value budget before copying the rest', () => {
    const many = Array.from({ length: DRAFT_BODY_MAX_VALUES + 1 }, () => 0)
    expect(cleanBody([{ many }])).toEqual({ ok: false, refusal: 'too-large' })
  })

  test('a cycle stops at the depth limit, a graph that doubles at every level at the value budget', () => {
    const cycle: Record<string, unknown> = {}
    cycle.self = cycle
    expect(cleanBody([cycle])).toEqual({ ok: false, refusal: 'too-deep' })

    // Every value is read through a getter that counts, so the test sees how much of the graph the
    // walk visited. Past twice the budget the getter throws, so a walk with no budget fails at
    // once instead of running for ever.
    let reads = 0
    const counted = (value: unknown) => () => {
      reads++
      if (reads > 2 * DRAFT_BODY_MAX_VALUES) throw new Error('read past the value budget')
      return value
    }
    let graph: Record<string, unknown> = {}
    for (let level = 0; level < 40; level++) {
      const child = graph
      graph = {}
      Object.defineProperty(graph, 'l', { get: counted(child), enumerable: true })
      Object.defineProperty(graph, 'r', { get: counted(child), enumerable: true })
    }

    expect(cleanBody([graph])).toEqual({ ok: false, refusal: 'too-large' })
    // Refused because the count reached the budget: every value up to it was read, and no more
    // than the last object's other entry past it.
    expect(reads).toBeGreaterThanOrEqual(DRAFT_BODY_MAX_VALUES - 1)
    expect(reads).toBeLessThanOrEqual(DRAFT_BODY_MAX_VALUES + 1)
  })
})
