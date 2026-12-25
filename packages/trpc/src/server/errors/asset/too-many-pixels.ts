import { IMAGE_LIMIT_TEXT } from '@hux/content'

import { Data } from 'effect'

import type { ErrorReason } from '../reasons'

/** A frame has more than `MAX_FRAME_PIXELS` pixels. */
export class AssetTooManyPixelsError extends Data.TaggedError('AssetTooManyPixelsError') {
  readonly reason: ErrorReason = 'asset-too-many-pixels'

  override readonly message = `This image has more than ${IMAGE_LIMIT_TEXT.framePixels}. Use a smaller image.`
}
