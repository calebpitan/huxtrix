'use client'

import { createContext, use } from 'react'

/**
 * What publish needs from the uploads (#76), and the one place #76 joins it. Publish calls `settle`
 * after the draft is locked and before it saves: no upload of the draft may be in flight when the
 * last save is sent, and a failed one stops the publish.
 *
 * #76 provides a value through `PublishUploadsContext` that:
 *
 * - resolves `settle(draftId)` once no upload of the draft (`null`: the new draft) is in flight, and
 *   answers how many of them failed;
 * - writes an image into the body only as `{ type: 'img', id, assetId, children: [{ text: '' }] }`;
 * - never puts a pending or failed asset in a save (cover, gallery or body).
 *
 * Until then nothing uploads, so the default answers at once with no failure. The server's
 * `image-uploading` and `image-not-usable` stay the backstop.
 */
export interface PublishUploads {
  settle(draftId: string | null): Promise<{ failed: number }>
}

export const NO_UPLOADS: PublishUploads = {
  settle: () => Promise.resolve({ failed: 0 }),
}

export const PublishUploadsContext = createContext<PublishUploads>(NO_UPLOADS)

export function usePublishUploads(): PublishUploads {
  return use(PublishUploadsContext)
}
