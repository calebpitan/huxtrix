import { Data } from 'effect'

import type { ErrorReason } from '../reasons'

/** The upload's leading bytes are not a JPEG, PNG, WebP, or GIF, or the image could not be decoded. */
export class AssetNotAnImageError extends Data.TaggedError('AssetNotAnImageError') {
  readonly reason: ErrorReason = 'asset-not-an-image'

  override readonly message = "This file isn't a JPEG, PNG, WebP, or GIF image."
}
