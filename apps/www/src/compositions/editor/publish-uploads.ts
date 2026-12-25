'use client'

import { createContext, use } from 'react'

/**
 * Where an image of a draft can be: its cover, a short post's gallery (`media`), or its body. #76
 * declares this and `SettledImages` in `live-images.ts` and re-exports them from here.
 */
export type ImageField = 'cover' | 'media' | 'body'

/** What `PublishUploads.settle` answers once no upload the draft shows is in flight. */
export interface SettledImages {
  /** The uploads the draft shows that will not be saved: failed, canceled, from another page, … */
  failed: number
  /** Where those are, without repeats; may be empty while `failed` is not */
  fields: ImageField[]
}

/**
 * What publish needs from the uploads (#76), and the one place #76 joins it. Publish calls `settle`
 * after the draft is locked and before it saves: no upload of the draft may be in flight when the
 * last save is sent, and one that will not be saved stops the publish.
 *
 * #76 provides a value through `PublishUploadsContext` that:
 *
 * - resolves `settle(draftId)` once no upload the draft (`null`: the new draft) shows is in
 *   flight, with how many will not be saved and where;
 * - rejects with a `DOMException` named `AbortError` when `signal` aborts, at once when it is
 *   already aborted. Aborting ends the wait only: the uploads go on. Publish bounds the wait
 *   itself too (`PUBLISH_UPLOADS_TIMEOUT_MS`), so a value that ignores the signal cannot hold a
 *   publish;
 * - writes an image into the body only as `{ type: 'img', id, assetId, children: [{ text: '' }] }`;
 * - never puts a pending or failed asset in a save (cover, gallery or body).
 *
 * Until then nothing uploads, so the default answers at once with no failure. The server's
 * `image-uploading` and `image-not-usable` stay the backstop.
 */
export interface PublishUploads {
  settle(draftId: string | null, signal?: AbortSignal): Promise<SettledImages>
}

export const NO_UPLOADS: PublishUploads = {
  settle: () => Promise.resolve({ failed: 0, fields: [] }),
}

export const PublishUploadsContext = createContext<PublishUploads>(NO_UPLOADS)

export function usePublishUploads(): PublishUploads {
  return use(PublishUploadsContext)
}
