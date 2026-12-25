import { IMAGE_LIMIT_TEXT } from '@hux/content'

import { Data } from 'effect'

import type { ErrorReason } from '../reasons'

/**
 * Which check refused an upload as not an image, for the confirm log line. Never sent.
 *
 * - `sniff`: the leading bytes are not JPEG, PNG, WebP, or GIF.
 * - `header`: sharp could not read the headers.
 * - `format`: sharp read the headers as another format than the leading bytes.
 * - `decode`: decoding or re-encoding failed.
 */
export type NotAnImageCheck = 'sniff' | 'header' | 'format' | 'decode'

export interface AssetNotAnImageArgs {
  /** Absent when the refusal is repeated from a stored row, which keeps only the reason */
  check?: NotAnImageCheck
  /**
   * The libvips operation that failed, such as `pngload_buffer` or `VipsJpeg`: the identifier its
   * message starts with, when it starts with one. Never the message.
   */
  operation?: string
}

/** The upload's leading bytes are not a JPEG, PNG, WebP, or GIF, or the image could not be decoded. */
export class AssetNotAnImageError extends Data.TaggedError(
  'AssetNotAnImageError',
)<AssetNotAnImageArgs> {
  readonly reason: ErrorReason = 'asset-not-an-image'

  override readonly message = `This file isn't a ${IMAGE_LIMIT_TEXT.types} image.`
}
