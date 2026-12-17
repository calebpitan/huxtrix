import { describe, expect, test } from 'vitest'

import { SLUG_MAX_LENGTH, isValidSlug } from './limits'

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
