import { TRPCError } from '@trpc/server'

import { AssetAnimationTooLargeError } from './animation-too-large'
import { AssetBusyError } from './busy'
import { AssetConfirmBatchedError } from './confirm-batched'
import { AssetNotAnImageError } from './not-an-image'
import { AssetNotFoundError } from './not-found'
import { AssetProcessingTimeoutError } from './processing-timeout'
import { StorageUnavailableError } from './storage-unavailable'
import { AssetTooLargeError } from './too-large'
import { AssetTooManyFramesError } from './too-many-frames'
import { AssetTooManyPixelsError } from './too-many-pixels'
import { AssetTooWideOrTallError } from './too-wide-or-tall'
import { AssetTypeMismatchError } from './type-mismatch'
import { AssetTypeNotAllowedError } from './type-not-allowed'
import { AssetUploadExpiredError } from './upload-expired'
import { UploadLimitReachedError } from './upload-limit-reached'
import { AssetUploadMissingError } from './upload-missing'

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
  [AssetTypeNotAllowedError, 'BAD_REQUEST'],
  [AssetUploadMissingError, 'PRECONDITION_FAILED'],
  [AssetUploadExpiredError, 'PRECONDITION_FAILED'],
  [AssetConfirmBatchedError, 'BAD_REQUEST'],
  [AssetNotFoundError, 'NOT_FOUND'],
  [UploadLimitReachedError, 'TOO_MANY_REQUESTS'],
  [StorageUnavailableError, 'SERVICE_UNAVAILABLE'],
]

export function mapAssetEffectError(error: unknown): TRPCError | undefined {
  for (const [ErrorClass, code] of CODES) {
    if (error instanceof ErrorClass) {
      return new TRPCError({ code, message: error.message, cause: error })
    }
  }
  return undefined
}
