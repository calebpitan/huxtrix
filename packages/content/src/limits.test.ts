import { describe, expect, test } from 'vitest'

import { DRAFT_BODY_MAX_BYTES, DRAFT_BODY_MAX_DEPTH, SLUG_MAX_LENGTH, isValidSlug } from './limits'

describe('isValidSlug', () => {
  test.for(['a', 'hello-world', 'post-2026-ab12', 'x'.repeat(SLUG_MAX_LENGTH)])(
    'accepts %s',
    (slug) => {
      expect(isValidSlug(slug)).toBe(true)
    },
  )

  test.for([
    '',
    'Hello',
    'two  words',
    'a--b',
    '-a',
    'a-',
    'café',
    'x'.repeat(SLUG_MAX_LENGTH + 1),
  ])('refuses %j', (slug) => {
    expect(isValidSlug(slug)).toBe(false)
  })
})

describe('the draft body limits', () => {
  test('are positive whole numbers', () => {
    for (const limit of [DRAFT_BODY_MAX_BYTES, DRAFT_BODY_MAX_DEPTH]) {
      expect(Number.isInteger(limit) && limit > 0).toBe(true)
    }
  })
})
