import { randomBytes } from 'node:crypto'

import { IMAGE_TYPE_NAMES, type ImageType } from '../image/sniff'

/**
 * The key of an asset's upload in the uploads bucket. Derived from the id and never stored: the
 * bucket is private, and its lifecycle rule removes what the server does not.
 */
export function assetUploadKey(assetId: string): string {
  return `u/${assetId}`
}

/**
 * A new key in the images bucket: `i/`, 16 random bytes as base64url (22 characters), and the
 * extension of the type written. Not the asset's id: a public URL lives as long as its post, and a
 * ULID would show when the image was uploaded. The extension is there because Cloudflare caches
 * by it.
 */
export function newAssetImageKey(type: ImageType): string {
  return `i/${randomBytes(16).toString('base64url')}.${IMAGE_TYPE_NAMES[type].extension}`
}

/** The headers every images object is written with: it never changes under its key. */
export const IMAGE_CACHE_CONTROL = 'public, max-age=31536000, immutable'
