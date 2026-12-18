import { Data } from 'effect'

import type { ErrorReason } from '../reasons'

/**
 * Decoding or re-encoding ran past `IMAGE_TIMEOUT_SECONDS`. A refusal, not "not an image": the
 * file may be a valid image that is too costly to process here.
 */
export class AssetProcessingTimeoutError extends Data.TaggedError('AssetProcessingTimeoutError') {
  readonly reason: ErrorReason = 'asset-processing-timeout'

  override readonly message = 'This image took too long to process. Try a smaller one.'
}
