import { Data } from 'effect'

import type { ErrorReason } from '../reasons'

/** The author has created `UPLOADS_PER_DAY` uploads in the last 24 hours, refused ones included. */
export class UploadLimitReachedError extends Data.TaggedError('UploadLimitReachedError') {
  readonly reason: ErrorReason = 'upload-limit-reached'

  override readonly message = "You've reached today's upload limit. Try again tomorrow."
}
