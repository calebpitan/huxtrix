import { Data } from 'effect'

import type { ErrorReason } from '../reasons'

/** The caller has no asset with this id. Another author's asset gets the same answer. */
export class AssetNotFoundError extends Data.TaggedError('AssetNotFoundError') {
  readonly reason: ErrorReason = 'asset-not-found'

  override readonly message = 'Image not found.'
}
