import { KEYS, type TElement } from 'platejs'

import type { ImageRef } from '@/lib/uploads/images'

/**
 * An image node of the article's body: `{ type: 'img', assetId }` for a stored image, or
 * `{ type: 'img', uploadId }` for one added in this session. It keeps that shape for as long as
 * the session lives; what it draws comes from the session, never from the node.
 */
export function imageNodeOf(ref: ImageRef): TElement {
  return 'assetId' in ref
    ? { type: KEYS.img, assetId: ref.assetId, children: [{ text: '' }] }
    : { type: KEYS.img, uploadId: ref.uploadId, children: [{ text: '' }] }
}

/** Whether a node is an image node, whatever it holds */
export function isImageNode(node: unknown): node is TElement {
  return typeof node === 'object' && node !== null && 'type' in node && node.type === KEYS.img
}

/**
 * The reference an image node holds, or `null` for one that holds none (a stored node from before
 * uploads, with only a `url`): that one is never drawn from its `url`, and a save leaves it
 * out (`saved-images.ts`).
 */
export function refOfImageNode(node: unknown): ImageRef | null {
  if (!isImageNode(node)) return null
  const fields = node as { assetId?: unknown; uploadId?: unknown }
  if (typeof fields.assetId === 'string' && fields.assetId) return { assetId: fields.assetId }
  if (typeof fields.uploadId === 'string' && fields.uploadId) return { uploadId: fields.uploadId }
  return null
}
