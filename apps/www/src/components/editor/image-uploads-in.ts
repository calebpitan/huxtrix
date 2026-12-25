import type { SessionImages } from '@/lib/uploads/images'

import { refOfImageNode } from './image-ref'

/** Every `uploadId` the value's image nodes hold, at any depth */
export function uploadIdsIn(value: unknown): Set<string> {
  const ids = new Set<string>()
  const walk = (node: unknown) => {
    if (Array.isArray(node)) {
      node.forEach(walk)
      return
    }
    const ref = refOfImageNode(node)
    if (ref && 'uploadId' in ref) ids.add(ref.uploadId)
    if (typeof node === 'object' && node !== null && 'children' in node) walk(node.children)
  }
  walk(value)
  return ids
}

/**
 * Cancels each upload that `before` showed and `after` does not: the last node that showed it is
 * gone, by Remove or by any other edit. An undo brings the node back canceled, with Retry. A ready
 * upload is not affected.
 */
export function cancelUploadsLeft(
  before: ReadonlySet<string>,
  after: ReadonlySet<string>,
  images: SessionImages,
) {
  for (const id of before) {
    if (!after.has(id)) images.cancel(id)
  }
}
