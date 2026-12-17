import { Data } from 'effect'

import type { ErrorReason } from '../reasons'

/**
 * The request body is over the byte cap. Thrown while tRPC reads the body, before any procedure,
 * so every call in the request answers with it.
 */
export class RequestTooLargeError extends Data.TaggedError('RequestTooLargeError') {
  readonly reason: ErrorReason = 'request-too-large'
  readonly message = 'This request is too large.'
}
