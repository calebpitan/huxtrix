import { IMAGE_LIMIT_TEXT } from '@hux/content'

import { Data } from 'effect'

import type { ErrorReason } from '../reasons'

/** The declared type is not one of the four image types an upload may be. */
export class AssetTypeNotAllowedError extends Data.TaggedError('AssetTypeNotAllowedError') {
  readonly reason: ErrorReason = 'asset-type-not-allowed'

  override readonly message = `This file type isn't supported. Use a ${IMAGE_LIMIT_TEXT.types} image.`
}
