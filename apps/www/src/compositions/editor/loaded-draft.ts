import { BODY_FORMAT, isOpenableBody } from '@hux/content'

import type { ImageListing } from '@/lib/uploads/images'

import type { SavedCopy } from './conflict-copy'
import { type DraftBodyIssue, type DraftCopy, initialDraft } from './draft-store'
import { serializePlateBody } from './draft-text'

/** Moved to `@hux/content`; this re-export stays until the branches that import it here merge. */
export { isOpenableBody }

/**
 * A stored draft as the server sends it to the editor: what `draft.get` returns, without the
 * timestamps nothing shows. The body is the stored node array, turned into the editor's string in
 * the browser.
 */
export interface LoadedDraft {
  id: string
  revision: number
  type: 'post' | 'article'
  title: string
  subtitle: string
  body: Record<string, unknown>[]
  bodyFormat: number
  spaceId: string | null
  tags: string[]
  visibility: 'everyone' | 'space'
  rewardsEnabled: boolean
  coverAssetId: string | null
  media: string[]
  /**
   * The draft's ready images as `asset.listForDraft` answered them when the page loaded, or `null`
   * when they could not be read (no storage, a fault): every image is then unknown, never missing.
   */
  images: LoadedImages | null
}

/**
 * The listing the session's images resolve stored ids against: `complete` is `false` when the
 * server cut the list, so an id not in it may still be the draft's.
 */
export type LoadedImages = ImageListing

export type LoadedBody = { body: string; issue: null } | { body: ''; issue: DraftBodyIssue }

const UNREADABLE: LoadedBody = { body: '', issue: 'unreadable' }

/**
 * The editor's body for a stored one: `''` for a body with no text and no image (as the editor
 * stores it), the JSON of the nodes when Plate can open them, or the `unreadable` issue when the
 * format is one this page does not know or the shape is one Plate would reject. Checked before
 * Plate sees anything.
 */
export function readLoadedBody(body: unknown, bodyFormat: number): LoadedBody {
  if (bodyFormat !== BODY_FORMAT) return UNREADABLE
  if (!isOpenableBody(body)) return UNREADABLE
  return { body: serializePlateBody(body), issue: null }
}

/**
 * The session copy of a loaded draft. The cover and the gallery are the stored asset ids, as
 * references the session's images resolve against the listing that came with the draft.
 */
export function copyFromLoaded(loaded: LoadedDraft): DraftCopy {
  const { body, issue } = readLoadedBody(loaded.body, loaded.bodyFormat)
  return {
    draft: {
      ...initialDraft,
      type: loaded.type,
      title: loaded.title,
      subtitle: loaded.subtitle,
      body,
      spaceId: loaded.spaceId,
      tags: [...loaded.tags],
      visibility: loaded.visibility,
      rewardsEnabled: loaded.rewardsEnabled,
      cover: loaded.coverAssetId === null ? null : { assetId: loaded.coverAssetId },
      media: loaded.media.map((assetId) => ({ assetId })),
    },
    revision: loaded.revision,
    stored: { coverAssetId: loaded.coverAssetId, media: [...loaded.media] },
    bodyIssue: issue,
    images: loaded.images,
  }
}

/**
 * The session copy of a saved copy a conflict handed back (#72): it comes with no listing of the
 * draft's images. The session then keeps the listing it has, as not complete, so an image it knew
 * is drawn as before and one it never knew is `unknown` (never drawn as `missing`, with a Remove)
 * until the page reads them again (`DraftSession.relistImages`).
 */
export function copyFromSaved(copy: SavedCopy): DraftCopy {
  return copyFromLoaded({ ...copy, images: null })
}

/** What `asset.listForDraft` answers, as the listing a session's images resolve against */
export function listingOf(answer: {
  images: readonly { id: string; url: string; width: number; height: number }[]
  complete: boolean
}): LoadedImages {
  return {
    images: answer.images.map(({ id, url, width, height }) => ({ id, url, width, height })),
    complete: answer.complete,
  }
}
