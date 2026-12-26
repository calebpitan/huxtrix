import { IMAGE_LIMIT_TEXT } from '@hux/content'

import { Data } from 'effect'

import type { ErrorReason } from '../reasons'

/** An animation has more than `MAX_FRAMES` frames. */
export class AssetTooManyFramesError extends Data.TaggedError('AssetTooManyFramesError') {
  readonly reason: ErrorReason = 'asset-too-many-frames'

  override readonly message = `This animation has more than ${IMAGE_LIMIT_TEXT.frames}.`
}
