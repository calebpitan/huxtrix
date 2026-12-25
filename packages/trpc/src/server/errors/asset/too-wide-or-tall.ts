import { IMAGE_LIMIT_TEXT } from '@hux/content'

import { Data } from 'effect'

import type { ErrorReason } from '../reasons'

/** A side is longer than `MAX_SIDE`. */
export class AssetTooWideOrTallError extends Data.TaggedError('AssetTooWideOrTallError') {
  readonly reason: ErrorReason = 'asset-too-wide-or-tall'

  override readonly message = `This image is wider or taller than ${IMAGE_LIMIT_TEXT.side}.`
}
