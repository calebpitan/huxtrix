import { describe, expect, test } from 'vitest'

import { userNotFoundByUsername } from './query'

describe('userNotFoundByUsername', () => {
  test('names at most 32 characters, counted as code points', () => {
    // 31 letters and one emoji are 32 code points but 33 UTF-16 units.
    const username = `${'a'.repeat(31)}😀${'b'.repeat(10)}`
    expect(userNotFoundByUsername(username).info.value).toBe(`${'a'.repeat(31)}😀`)
  })

  test('never ends in half a character', () => {
    const value = userNotFoundByUsername('😀'.repeat(40)).info.value
    expect(Array.from(value)).toHaveLength(32)
    expect(value).toBe('😀'.repeat(32))
  })
})
