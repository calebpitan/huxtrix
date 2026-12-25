import type { SessionImages } from '@/lib/uploads/images'

import type { DraftCover } from './draft-store'

/** Whether the cover is an upload that has not become an image: in flight, failed or canceled */
function unfinished(cover: { uploadId: string }, images: SessionImages): boolean {
  const view = images.resolve(cover)
  return !(view.phase === 'upload' && view.upload.phase === 'ready')
}

/** The stored cover an upload stands in for: the one a save keeps until the upload is ready */
function standingCover(cover: DraftCover, images: SessionImages): string | null {
  if ('assetId' in cover) return cover.assetId
  const view = images.resolve(cover)
  if (view.phase === 'upload' && view.upload.phase === 'ready') return view.upload.assetId
  return cover.replaces
}

/**
 * The cover after the author chose a file, uploading as `uploadId`. It replaces the cover that
 * stands now: a stored one, a ready upload, or what an unfinished upload replaces (that upload is
 * canceled, since nothing shows it any more).
 */
export function coverAfterChoosing(
  cover: DraftCover | null,
  uploadId: string,
  images: SessionImages,
): DraftCover {
  if (cover === null) return { uploadId, replaces: null }
  const replaces = standingCover(cover, images)
  if ('uploadId' in cover && unfinished(cover, images)) images.cancel(cover.uploadId)
  return { uploadId, replaces }
}

/**
 * The cover after Remove. An unfinished replacement is canceled and the cover it replaced comes
 * back; a cover with no upload in flight (stored, or a ready upload) is cleared.
 */
export function coverAfterRemoving(
  cover: DraftCover | null,
  images: SessionImages,
): DraftCover | null {
  if (cover === null || !('uploadId' in cover) || !unfinished(cover, images)) return null
  images.cancel(cover.uploadId)
  return cover.replaces === null ? null : { assetId: cover.replaces }
}

/**
 * The asset id a save writes as the cover: a ready one, or the stored cover an unfinished upload
 * replaces, so a failed replacement never loses the cover. `null` for none, or one gone.
 */
export function savedCoverId(cover: DraftCover | null, images: SessionImages): string | null {
  if (cover === null) return null
  const standing = standingCover(cover, images)
  if (standing === null) return null
  return images.savedRef({ assetId: standing })?.assetId ?? null
}
