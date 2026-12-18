import { TRPCError } from '@trpc/server'

import superjson from 'superjson'
import { describe, expect, test } from 'vitest'

import { INPUT_MAX_DEPTH, deserializeInput, isDeeperThan } from './transformer'

/** An array nested `depth` levels deep, built without recursion. */
function nested(depth: number): unknown {
  let value: unknown = []
  for (let i = 1; i < depth; i++) value = [value]
  return value
}

function refusalOf(run: () => unknown): TRPCError {
  try {
    run()
  } catch (error) {
    expect(error).toBeInstanceOf(TRPCError)
    return error as TRPCError
  }
  throw new Error('expected a refusal')
}

describe('isDeeperThan', () => {
  test('counts objects and arrays, not leaves', () => {
    expect(isDeeperThan(nested(3), 3)).toBe(false)
    expect(isDeeperThan(nested(4), 3)).toBe(true)
    expect(isDeeperThan('text', 0)).toBe(false)
    expect(isDeeperThan({ a: { b: 1 } }, 2)).toBe(false)
  })

  test('walks 100,000 levels without overflowing', () => {
    expect(isDeeperThan(nested(100_000), INPUT_MAX_DEPTH)).toBe(true)
  })
})

describe('deserializeInput', () => {
  test('decodes at the limit and refuses one level past it', () => {
    // The `{ json }` wrapper is the first level.
    expect(deserializeInput({ json: nested(INPUT_MAX_DEPTH - 1) })).toEqual(
      nested(INPUT_MAX_DEPTH - 1),
    )

    const error = refusalOf(() => deserializeInput({ json: nested(INPUT_MAX_DEPTH) }))
    expect(error.code).toBe('BAD_REQUEST')
    expect(error.cause).toMatchObject({ reason: 'input-too-deep' })
  })

  test('still decodes what superjson encodes', () => {
    const value = { at: new Date('2026-12-17T00:00:00Z'), tags: new Set(['a']), n: undefined }
    expect(deserializeInput(superjson.serialize(value))).toEqual(value)
  })

  test('never applies shared references: equal values, no shared identity', () => {
    const shared = { x: 1 }
    const decoded = deserializeInput(superjson.serialize({ a: shared, b: shared })) as {
      a: object
      b: object
    }
    expect(decoded).toEqual({ a: { x: 1 }, b: { x: 1 } })
    expect(decoded.a).not.toBe(decoded.b)
  })

  test('drops a __proto__ key at any depth, and keeps constructor and prototype', () => {
    const encoded = JSON.parse(
      '{"json":{"__proto__":{"a":1},"b":[{"__proto__":{"c":1},"constructor":1,"prototype":2}]}}',
    ) as unknown

    const decoded = deserializeInput(encoded) as { b: object[] }

    expect(Object.getPrototypeOf(decoded)).toBe(Object.prototype)
    expect(Object.getPrototypeOf(decoded.b[0])).toBe(Object.prototype)
    expect(decoded).toEqual({ b: [{ constructor: 1, prototype: 2 }] })
    expect(Object.keys(decoded.b[0] ?? {})).toEqual(['constructor', 'prototype'])
    expect(Object.prototype).not.toHaveProperty('a')
    expect(Object.prototype).not.toHaveProperty('c')
  })

  test('refuses what superjson cannot decode as BAD_REQUEST', () => {
    const unknownClass = { json: {}, meta: { values: { '': [['class', 'Nope']] } } }
    expect(refusalOf(() => deserializeInput(unknownClass)).code).toBe('BAD_REQUEST')
    expect(refusalOf(() => deserializeInput('not an envelope')).code).toBe('BAD_REQUEST')
  })
})
