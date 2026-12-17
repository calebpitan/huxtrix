import { Data } from 'effect'

import type { ErrorReason } from '../reasons'

/**
 * The caller has no draft with this id. Another author's draft gets the same answer, so a caller
 * cannot learn whether an id belongs to someone else.
 */
export class DraftNotFoundError extends Data.TaggedError('DraftNotFoundError') {
  readonly reason: ErrorReason = 'draft-not-found'

  get message() {
    return 'Draft not found.'
  }
}
