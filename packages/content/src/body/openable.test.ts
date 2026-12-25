import { describe, expect, test } from 'vitest'

import { DRAFT_BODY_MAX_DEPTH } from '../limits'
import { isOpenableBody } from './openable'

/** A paragraph inside `levels` quotes. */
function quoted(levels: number): unknown[] {
  let node: unknown = { type: 'p', children: [{ text: 'x' }] }
  for (let i = 0; i < levels; i++) node = { type: 'blockquote', children: [node] }
  return [node]
}

describe('isOpenableBody', () => {
  test('opens an array of elements with leaves', () => {
    expect(isOpenableBody([{ type: 'p', children: [{ text: 'x' }] }])).toBe(true)
    expect(isOpenableBody([])).toBe(true)
  })

  test.each<[string, unknown]>([
    ['not an array', { type: 'p', children: [{ text: 'x' }] }],
    ['a leaf at the top', [{ text: 'x' }]],
    ['an element with no children', [{ type: 'p', children: [] }]],
    ['a child that is neither a leaf nor an element', [{ type: 'p', children: [7] }]],
    ['a string in place of children', [{ type: 'p', children: 'x' }]],
  ])('refuses %s', (_name, body) => {
    expect(isOpenableBody(body)).toBe(false)
  })

  test(`refuses a body nested past ${DRAFT_BODY_MAX_DEPTH} levels, counted as the save counts`, () => {
    // Each quote is an object and its children array: two levels. The body's array is level 1,
    // the paragraph and its children two more, the leaf the last.
    const fits = Math.floor((DRAFT_BODY_MAX_DEPTH - 4) / 2)
    expect(isOpenableBody(quoted(fits))).toBe(true)
    expect(isOpenableBody(quoted(fits + 1))).toBe(false)
    expect(isOpenableBody(quoted(100_000))).toBe(false)
  })
})
