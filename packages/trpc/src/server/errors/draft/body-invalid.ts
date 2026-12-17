import { Data } from 'effect'

import type { ErrorReason } from '../reasons'

/**
 * The body holds a value JSON cannot: a date, a map, a set, a bigint, `undefined`, a number that
 * is not finite, or an object that is not plain. The editor never sends one; a retry would send it
 * again, so the client must not retry.
 */
export class DraftBodyInvalidError extends Data.TaggedError('DraftBodyInvalidError') {
  readonly reason: ErrorReason = 'draft-body-invalid'
  readonly message = 'This draft holds content that cannot be saved.'
}
