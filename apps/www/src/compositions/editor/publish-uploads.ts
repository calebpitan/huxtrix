'use client'

import { createContext, use } from 'react'

import type { SettledImages } from './live-images'

/**
 * What publish needs from the uploads (#76), and the one place #76 joins it. Publish calls `settle`
 * after the local check and before the last save: no upload of the draft may be in flight when the
 * last save is sent, and a failed one stops the publish.
 *
 * `TextEditorProvider` provides the value, from `DraftStore.settleImages`:
 *
 * - `settle(draftId, signal)` resolves once no upload the draft shows (`null`: the new draft) is in
 *   flight. It answers how many shown uploads will not be saved (failed, canceled, from another
 *   page, or waiting for a first save that stopped) and in which fields: `cover`, `media` (a post's
 *   gallery), `body`. An aborted `signal` ends the wait, never the uploads, and the call rejects
 *   with an `AbortError`;
 * - a save writes an image into the body only as `{ type: 'img', id, assetId, children }`;
 * - a save never carries a pending or failed asset (cover, gallery or body).
 *
 * Outside the provider nothing uploads, so the default answers at once with no failure. The
 * server's `image-uploading` and `image-not-usable` stay the backstop.
 */
export interface PublishUploads {
  settle(draftId: string | null, signal?: AbortSignal): Promise<SettledImages>
}

export type { ImageField, SettledImages } from './live-images'

export const NO_UPLOADS: PublishUploads = {
  settle: () => Promise.resolve({ failed: 0, fields: [] }),
}

export const PublishUploadsContext = createContext<PublishUploads>(NO_UPLOADS)

export function usePublishUploads(): PublishUploads {
  return use(PublishUploadsContext)
}
