import { Data } from 'effect'

import type { ErrorReason } from '../reasons'

/**
 * The body nests deeper than `DRAFT_BODY_MAX_DEPTH`.
 */
export class DraftBodyTooDeepError extends Data.TaggedError('DraftBodyTooDeepError') {
  readonly reason: ErrorReason = 'draft-body-too-deep'
  readonly message = 'This draft is nested too deeply to save.'
}
