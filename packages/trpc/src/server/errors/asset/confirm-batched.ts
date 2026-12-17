import { Data } from 'effect'

import type { ErrorReason } from '../reasons'

/** A developer error: `asset.confirm` came in a batch, where one slow confirm would hold every
 * answer of the batch. Never shown to an author. */
export class AssetConfirmBatchedError extends Data.TaggedError('AssetConfirmBatchedError') {
  readonly reason: ErrorReason = 'asset-confirm-batched'

  override readonly message = 'asset.confirm must be sent on its own, not in a batch.'
}
