import type { ImageTypeName } from '@hux/content'

import { Data } from 'effect'

import type { ErrorReason } from '../reasons'

export type { ImageTypeName }

export interface AssetTypeMismatchArgs {
  /**
   * The type the upload was declared as and the type its bytes are. Absent when the refusal is
   * repeated from a stored row, which keeps the reason but not the detected type.
   */
  types?: {
    declared: { name: ImageTypeName; extension: string }
    actual: { name: ImageTypeName; extension: string }
  }
}

/** The upload is an allowed image type, but not the one it was declared as. */
export class AssetTypeMismatchError extends Data.TaggedError(
  'AssetTypeMismatchError',
)<AssetTypeMismatchArgs> {
  readonly reason: ErrorReason = 'asset-type-mismatch'

  get message() {
    if (!this.types)
      return "This file's type doesn't match its name. Add it again with the right name."
    const { declared, actual } = this.types
    return `This file is a ${actual.name} image, but it was added as a ${declared.name}. Rename it to end in .${actual.extension} and add it again.`
  }
}
