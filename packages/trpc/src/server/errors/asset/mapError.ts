import { TRPCError } from '@trpc/server'

import { AssetAnimationTooLargeError } from './animation-too-large'
import { AssetBusyError } from './busy'
import { AssetNotAnImageError } from './not-an-image'
import { AssetProcessingTimeoutError } from './processing-timeout'
import { AssetTooLargeError } from './too-large'
import { AssetTooManyFramesError } from './too-many-frames'
import { AssetTooManyPixelsError } from './too-many-pixels'
import { AssetTooWideOrTallError } from './too-wide-or-tall'
import { AssetTypeMismatchError } from './type-mismatch'

type Code = TRPCError['code']

const CODES: [new (...args: never[]) => Error, Code][] = [
  [AssetTooLargeError, 'PAYLOAD_TOO_LARGE'],
  [AssetNotAnImageError, 'UNPROCESSABLE_CONTENT'],
  [AssetTypeMismatchError, 'UNPROCESSABLE_CONTENT'],
  [AssetTooManyPixelsError, 'UNPROCESSABLE_CONTENT'],
  [AssetTooWideOrTallError, 'UNPROCESSABLE_CONTENT'],
  [AssetTooManyFramesError, 'UNPROCESSABLE_CONTENT'],
  [AssetAnimationTooLargeError, 'UNPROCESSABLE_CONTENT'],
  [AssetProcessingTimeoutError, 'UNPROCESSABLE_CONTENT'],
  [AssetBusyError, 'CONFLICT'],
]

export function mapAssetEffectError(error: unknown): TRPCError | undefined {
  for (const [ErrorClass, code] of CODES) {
    if (error instanceof ErrorClass) {
      return new TRPCError({ code, message: error.message, cause: error })
    }
  }
  return undefined
}
