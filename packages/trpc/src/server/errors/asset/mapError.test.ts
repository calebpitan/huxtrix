import { describe, expect, test } from 'vitest'

import { AssetAnimationTooLargeError } from './animation-too-large'
import { AssetBusyError } from './busy'
import { mapAssetEffectError } from './mapError'
import { AssetNotAnImageError } from './not-an-image'
import { AssetProcessingTimeoutError } from './processing-timeout'
import { AssetTooLargeError } from './too-large'
import { AssetTooManyFramesError } from './too-many-frames'
import { AssetTooManyPixelsError } from './too-many-pixels'
import { AssetTooWideOrTallError } from './too-wide-or-tall'
import { AssetTypeMismatchError } from './type-mismatch'

describe('mapAssetEffectError', () => {
  test.each([
    [new AssetTooLargeError(), 'PAYLOAD_TOO_LARGE'],
    [new AssetNotAnImageError(), 'UNPROCESSABLE_CONTENT'],
    [new AssetTypeMismatchError({}), 'UNPROCESSABLE_CONTENT'],
    [new AssetTooManyPixelsError(), 'UNPROCESSABLE_CONTENT'],
    [new AssetTooWideOrTallError(), 'UNPROCESSABLE_CONTENT'],
    [new AssetTooManyFramesError(), 'UNPROCESSABLE_CONTENT'],
    [new AssetAnimationTooLargeError(), 'UNPROCESSABLE_CONTENT'],
    [new AssetProcessingTimeoutError(), 'UNPROCESSABLE_CONTENT'],
    [new AssetBusyError(), 'CONFLICT'],
  ])('maps %s', (error, code) => {
    const mapped = mapAssetEffectError(error)
    expect(mapped).toMatchObject({ code, message: error.message, cause: error })
  })

  test('leaves other errors alone', () => {
    expect(mapAssetEffectError(new Error('x'))).toBeUndefined()
  })

  test('a repeated mismatch names no type', () => {
    expect(new AssetTypeMismatchError({}).message).toBe(
      "This file's type doesn't match its name. Add it again with the right name.",
    )
  })
})
