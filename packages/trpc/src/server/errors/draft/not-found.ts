import { Data } from 'effect'

import type { ErrorReason } from '../reasons'

/**
 * The caller has no draft with this id, and someone else holds it: another author's draft, or a
 * post another author published from it. The answer says nothing about that draft or its author;
 * what a caller can learn from it is that the id is taken (`draft.get` answers `none` for a free
 * id).
 */
export class DraftNotFoundError extends Data.TaggedError('DraftNotFoundError') {
  readonly reason: ErrorReason = 'draft-not-found'

  readonly message = 'Draft not found.'
}
