import { fail } from 'effect/Cause'
import { describe, expect, test } from 'vitest'

import { mapEffectError } from '../../mapEffectError'
import { errorReasonOf } from '../reasons'
import { DraftNotFoundError } from './not-found'

describe('DraftNotFoundError', () => {
  test('maps to NOT_FOUND with its reason and message', () => {
    const error = mapEffectError(fail(new DraftNotFoundError()))

    expect(error.code).toBe('NOT_FOUND')
    expect(error.message).toBe('Draft not found.')
    expect(errorReasonOf(error)).toBe('draft-not-found')
  })
})
