import { describe, expect, test } from 'vitest'

import { CLEANUP_AGE_SECONDS, CONFIRM_LEASE_SECONDS, CONFIRM_WINDOW_SECONDS } from './limits'

describe('limits', () => {
  test('the cleanup never takes a row a confirm can still claim or hold', () => {
    // The last claim starts at the end of the window and lasts a lease.
    expect(CONFIRM_WINDOW_SECONDS + CONFIRM_LEASE_SECONDS).toBeLessThan(CLEANUP_AGE_SECONDS)
  })
})
