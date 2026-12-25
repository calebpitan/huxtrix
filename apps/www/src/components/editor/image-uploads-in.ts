import type { SessionImages } from '@/lib/uploads/images'

import { isImageNode, refOfImageNode } from './image-ref'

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

/** An upload the body shows, and its place among the body's images, counted from 1 */
export interface PlacedUpload {
  uploadId: string
  place: number
}

/**
 * Each image node of the value that holds an `uploadId`, in document order, with its place among
 * all the image nodes (a stored image and one with only a `url` count too): the name a person
 * reads it by, "Image 2".
 */
export function placedUploadsIn(value: unknown): PlacedUpload[] {
  const placed: PlacedUpload[] = []
  let place = 0
  const walk = (node: unknown) => {
    if (Array.isArray(node)) {
      node.forEach(walk)
      return
    }
    if (isImageNode(node)) {
      place += 1
      const ref = refOfImageNode(node)
      if (ref && 'uploadId' in ref) placed.push({ uploadId: ref.uploadId, place })
    }
    if (typeof node === 'object' && node !== null && 'children' in node) walk(node.children)
  }
  walk(value)
  return placed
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
