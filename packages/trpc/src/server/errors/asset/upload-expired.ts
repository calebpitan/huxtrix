import { Data } from 'effect'

import type { ErrorReason } from '../reasons'

/** The pending upload is older than the confirm window. The cleanup removes it. */
export class AssetUploadExpiredError extends Data.TaggedError('AssetUploadExpiredError') {
  readonly reason: ErrorReason = 'asset-upload-expired'

  override readonly message = 'This upload expired. Add the image again.'
}
