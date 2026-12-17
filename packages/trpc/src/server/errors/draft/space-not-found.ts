import { Data } from 'effect'

import type { ErrorReason } from '../reasons'

/**
 * The save names a space that does not exist (`fk_drafts_space_id_spaces` refused it).
 */
export class DraftSpaceNotFoundError extends Data.TaggedError('DraftSpaceNotFoundError') {
  readonly reason: ErrorReason = 'draft-space-not-found'
  readonly message = 'This space no longer exists. Choose another.'
}
