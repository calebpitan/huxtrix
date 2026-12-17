import { Data } from 'effect'

import type { ErrorReason } from '../reasons'

/** The frames of an animation hold more than `MAX_TOTAL_PIXELS` pixels in all. */
export class AssetAnimationTooLargeError extends Data.TaggedError('AssetAnimationTooLargeError') {
  readonly reason: ErrorReason = 'asset-animation-too-large'

  override readonly message = 'This animation is too large. Use fewer or smaller frames.'
}
