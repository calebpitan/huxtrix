import { BODY_FORMAT, DRAFT_BODY_MAX_DEPTH } from '@hux/content'

import type { ImageListing } from '@/lib/uploads/images'

import { type DraftBodyIssue, type DraftCopy, initialDraft } from './draft-store'
import { serializePlateBody } from './draft-text'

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
 * What a value is in the body: an array of nodes, a top-level node (an element), any other node (an
 * element or a leaf), or anything else (an attribute).
 */
type Role = 'nodes' | 'block' | 'node' | 'other'

function isContainer(value: unknown): value is object {
  return typeof value === 'object' && value !== null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return isContainer(value) && !Array.isArray(value)
}

/**
 * Whether `body` is a value Plate can open: an array of elements, where an element is an object with
 * a non-empty `children` array of elements or leaves (an object with a string `text`), nested at most
 * `DRAFT_BODY_MAX_DEPTH` deep. Depth counts arrays and objects, the body's own array being level 1,
 * as the save counts it. Walks with a stack, so a deep body cannot overflow the call stack.
 */
function isOpenableBody(body: unknown): boolean {
  const stack: [unknown, number, Role][] = [[body, 1, 'nodes']]

  for (let entry = stack.pop(); entry; entry = stack.pop()) {
    const [value, depth, role] = entry
    if (depth > DRAFT_BODY_MAX_DEPTH) return false

    if (role === 'nodes') {
      if (!Array.isArray(value)) return false
      const itemRole: Role = value === body ? 'block' : 'node'
      for (const item of value) stack.push([item, depth + 1, itemRole])
      continue
    }

    const isNode = role === 'block' || role === 'node'
    if (isNode) {
      if (!isRecord(value)) return false
      const leaf = role === 'node' && typeof value.text === 'string'
      const element = Array.isArray(value.children) && value.children.length > 0
      if (!leaf && !element) return false
    }

    if (!isContainer(value)) continue
    for (const [key, field] of Object.entries(value)) {
      if (!isContainer(field)) continue
      const childRole: Role = isNode && key === 'children' ? 'nodes' : 'other'
      stack.push([field, depth + 1, childRole])
    }
  }

  return true
}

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
