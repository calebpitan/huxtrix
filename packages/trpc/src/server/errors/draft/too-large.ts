import { Data } from 'effect'

import type { ErrorReason } from '../reasons'

/**
 * The cleaned body is over `DRAFT_BODY_MAX_BYTES` as JSON, or has more values than a body of
 * that size can hold.
 */
export class DraftTooLargeError extends Data.TaggedError('DraftTooLargeError') {
  readonly reason: ErrorReason = 'draft-too-large'
  readonly message = 'This draft is too large to save. The limit is 1 MB.'
}
