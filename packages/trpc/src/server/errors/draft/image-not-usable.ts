import { Data } from 'effect'

import type { ErrorReason } from '../reasons'

/**
 * A cover or gallery image the caller cannot use on this draft: missing, another author's, not
 * ready, uploaded for another draft, or already on a post. One answer for all of them.
 */
export class DraftImageNotUsableError extends Data.TaggedError('DraftImageNotUsableError') {
  readonly reason: ErrorReason = 'draft-image-not-usable'
  readonly message = "An image in the cover or gallery can't be used. Remove it to keep saving."
}
