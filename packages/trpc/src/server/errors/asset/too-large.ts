import { IMAGE_LIMIT_TEXT } from '@hux/content'

import { Data } from 'effect'

import type { ErrorReason } from '../reasons'

/** The upload is larger than `MAX_UPLOAD_BYTES`. */
export class AssetTooLargeError extends Data.TaggedError('AssetTooLargeError') {
  readonly reason: ErrorReason = 'asset-too-large'

  override readonly message = `This image is larger than ${IMAGE_LIMIT_TEXT.uploadSize}.`
}
