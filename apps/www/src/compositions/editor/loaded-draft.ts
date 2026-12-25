import { BODY_FORMAT, isOpenableBody } from '@hux/content'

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
}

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
 * The session copy of a loaded draft. The cover and the gallery start empty: the editor's
 * `coverUrl` and `media` hold browser URLs, and the stored asset ids are kept apart in `stored`.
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
    },
    revision: loaded.revision,
    stored: { coverAssetId: loaded.coverAssetId, media: [...loaded.media] },
    bodyIssue: issue,
  }
}
