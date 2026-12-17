import { TRPCError } from '@trpc/server'

import { DraftBodyInvalidError } from './body-invalid'
import { DraftBodyTooDeepError } from './body-too-deep'
import { DraftImageNotUsableError } from './image-not-usable'
import { DraftLimitReachedError } from './limit-reached'
import { DraftNotFoundError } from './not-found'
import { DraftPublishedError } from './published'
import { DraftSpaceNotFoundError } from './space-not-found'
import { DraftTooLargeError } from './too-large'

const CODES = [
  [DraftNotFoundError, 'NOT_FOUND'],
  [DraftPublishedError, 'NOT_FOUND'],
  [DraftTooLargeError, 'PAYLOAD_TOO_LARGE'],
  [DraftBodyTooDeepError, 'UNPROCESSABLE_CONTENT'],
  [DraftBodyInvalidError, 'UNPROCESSABLE_CONTENT'],
  [DraftSpaceNotFoundError, 'UNPROCESSABLE_CONTENT'],
  [DraftImageNotUsableError, 'UNPROCESSABLE_CONTENT'],
  [DraftLimitReachedError, 'UNPROCESSABLE_CONTENT'],
] as const

/** The tRPC error for a draft failure, with the tagged error as its cause, or `undefined`. */
export function mapDraftEffectError(error: unknown): TRPCError | undefined {
  for (const [ErrorClass, code] of CODES) {
    if (error instanceof ErrorClass) {
      return new TRPCError({ code, message: error.message, cause: error })
    }
  }
}
