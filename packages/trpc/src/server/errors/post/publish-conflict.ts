import { Data } from 'effect'

import type { ErrorReason } from '../reasons'

/**
 * Publish was asked for a revision the draft has moved past: another tab or window saved since
 * the page loaded. Nothing was published; the app reloads the draft before the author tries again.
 */
export class PublishConflictError extends Data.TaggedError('PublishConflictError') {
  readonly reason: ErrorReason = 'publish-conflict'

  readonly message = 'This draft changed since it was loaded. Nothing was published.'
}
