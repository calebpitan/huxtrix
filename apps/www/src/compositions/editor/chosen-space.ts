import type { LucideIcon } from 'lucide-react'

/** A space as the chooser draws it: the server's row and the app's presentation for its slug. */
export interface SpaceChoice {
  id: string
  slug: string
  name: string
  icon: LucideIcon
  members?: string
}

/** Where the space list is: still loading (or retrying), loaded, or failed. */
export type SpacesState = 'loading' | 'ready' | 'error'

export type ChosenSpace =
  | { kind: 'none' }
  | { kind: 'pending' }
  | { kind: 'chosen'; space: SpaceChoice }

const NONE: ChosenSpace = { kind: 'none' }
const PENDING: ChosenSpace = { kind: 'pending' }

/**
 * The space a draft is posting to, decided in one place for the chip, the posting row, the
 * checklist, the feed preview, and the publish check.
 *
 * - No id: none.
 * - An id while the list is loading: pending. The list may still hold it.
 * - An id the list holds: chosen.
 * - An id a loaded list does not hold (a space removed since the draft was saved), or any id when
 *   the list failed: none. The author is asked to choose again.
 */
export function resolveChosenSpace(
  spaceId: string | null,
  spaces: readonly SpaceChoice[],
  state: SpacesState,
): ChosenSpace {
  if (spaceId === null) return NONE

  const space = spaces.find((item) => item.id === spaceId)
  if (space) return { kind: 'chosen', space }

  return state === 'loading' ? PENDING : NONE
}
