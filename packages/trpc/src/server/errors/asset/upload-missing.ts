import { Data } from 'effect'

import type { ErrorReason } from '../reasons'

/** Confirm found no uploaded object. The row stays pending, so the client can upload and confirm again. */
export class AssetUploadMissingError extends Data.TaggedError('AssetUploadMissingError') {
  readonly reason: ErrorReason = 'asset-upload-missing'

  override readonly message = "The upload hasn't finished. Try again."
}
