import { describe, expect, test } from 'vitest'

import { BODY_NODES, INLINE_TYPES, LIST_TYPES, isBodyNodeType } from './schema'
import { READABLE_MARKS } from './types'

describe('the body table', () => {
  test('the reader sees the same inline and list types it saw before the table', () => {
    expect([...INLINE_TYPES].sort()).toEqual(['a', 'date', 'inline_equation', 'mention'])
    expect([...LIST_TYPES].sort()).toEqual(['ol', 'taskList', 'ul'])
  })

  test('every type a child list names is in the table', () => {
    for (const [type, spec] of Object.entries(BODY_NODES)) {
      if (typeof spec.children === 'string') continue
      for (const child of spec.children)
        expect(isBodyNodeType(child), `${type} > ${child}`).toBe(true)
    }
  })

  test('a void element holds one empty text, and only a void element does', () => {
    for (const [type, spec] of Object.entries(BODY_NODES)) {
      expect(spec.void, type).toBe(spec.children === 'empty')
    }
  })

  test('no key of a type shadows a mark or the element keys', () => {
    for (const [type, spec] of Object.entries(BODY_NODES)) {
      for (const key of Object.keys(spec.keys)) {
        expect(
          ['type', 'children', 'id', 'text', ...READABLE_MARKS],
          `${type}.${key}`,
        ).not.toContain(key)
      }
    }
  })

  test('only own keys are types', () => {
    expect(isBodyNodeType('toString')).toBe(false)
    expect(isBodyNodeType('__proto__')).toBe(false)
    expect(isBodyNodeType('constructor')).toBe(false)
  })
})
