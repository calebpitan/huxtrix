import { Data } from 'effect'

import type { ErrorReason } from '../reasons'

/** No image slot came free in time, or too many confirms are already waiting. The client retries. */
export class AssetBusyError extends Data.TaggedError('AssetBusyError') {
  readonly reason: ErrorReason = 'asset-busy'

  override readonly message = 'This image is still being processed. It will retry in a moment.'
}
