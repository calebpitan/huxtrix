import { Data } from 'effect'

import type { ErrorReason } from '../reasons'

/**
 * No published post at this address: none was written, it is deleted, it is not published yet, or
 * it is another author's. Every case gets the same answer, so a reader cannot tell them apart.
 */
export class PostNotFoundError extends Data.TaggedError('PostNotFoundError') {
  readonly reason: ErrorReason = 'post-not-found'

  readonly message = 'Post not found.'
}
