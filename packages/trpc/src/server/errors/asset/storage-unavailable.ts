import { Data } from 'effect'

import type { ErrorReason } from '../reasons'

/** The app runs with no object storage configured, as in local development without a bucket. */
export class StorageUnavailableError extends Data.TaggedError('StorageUnavailableError') {
  readonly reason: ErrorReason = 'storage-unavailable'

  override readonly message = "Image uploads aren't available right now."
}
