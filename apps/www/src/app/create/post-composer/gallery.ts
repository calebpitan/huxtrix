import { MEDIA_LIMIT } from '@hux/content'

import type { ImageRef, SessionImages } from '@/lib/uploads/images'

/**
 * The gallery after the author picked `files`: each one uploads and is appended, in picker order,
 * up to `MEDIA_LIMIT`. Files past the limit are not uploaded. An image still uploading, or failed
 * and not removed, holds its place.
 */
export function galleryAfterAdding(
  media: readonly ImageRef[],
  files: readonly File[],
  images: SessionImages,
): ImageRef[] {
  const room = Math.max(0, MEDIA_LIMIT - media.length)
  const added = files.slice(0, room).map((file) => ({ uploadId: images.add(file) }))
  return [...media, ...added]
}

/**
 * The gallery after Remove on the image at `index`. An upload the gallery no longer shows is
 * canceled, unless the same upload still shows at another index.
 */
export function galleryAfterRemoving(
  media: readonly ImageRef[],
  index: number,
  images: SessionImages,
): ImageRef[] {
  const removed = media[index]
  if (!removed) return [...media]
  const next = media.filter((_, at) => at !== index)
  if ('uploadId' in removed) {
    const stillShown = next.some((ref) => 'uploadId' in ref && ref.uploadId === removed.uploadId)
    if (!stillShown) images.cancel(removed.uploadId)
  }
  return next
}
