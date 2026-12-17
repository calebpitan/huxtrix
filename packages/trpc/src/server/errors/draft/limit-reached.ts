import { DRAFT_LIST_LIMIT } from '@hux/datasource'

import { Data } from 'effect'

import type { ErrorReason } from '../reasons'

/**
 * A first save by an author who already has `DRAFT_LIST_LIMIT` drafts.
 */
export class DraftLimitReachedError extends Data.TaggedError('DraftLimitReachedError') {
  readonly reason: ErrorReason = 'draft-limit-reached'
  readonly message = `You have ${DRAFT_LIST_LIMIT} drafts. Delete one to start another.`
}
