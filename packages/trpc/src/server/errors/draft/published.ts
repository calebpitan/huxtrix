import { Data } from 'effect'

import type { ErrorReason } from '../reasons'

/**
 * A save on a draft the caller published: the draft is gone and its post exists. `draft.get`
 * answers where the post is.
 */
export class DraftPublishedError extends Data.TaggedError('DraftPublishedError') {
  readonly reason: ErrorReason = 'draft-published'
  readonly message = 'This draft has been published.'
}
