import { createPaths, createRouteOf } from './paths'

/** The part of `window` the address change uses. */
export interface AddressWindow {
  location: Pick<Location, 'pathname' | 'search' | 'hash'>
  history: Pick<History, 'state' | 'replaceState'>
}

/**
 * The new draft was saved for the first time as `id`: its address becomes the draft's own, on the
 * step the author is on (`/create` to `/create/<id>`, `/create/publish` to `/create/<id>/publish`).
 * Nothing else happens: no navigation, no remount, the caret stays where it is.
 *
 * The state passed is the current one without Next's own keys (`__NA`, `_N`). Next's patched
 * `replaceState` then copies its keys back, keeps the others (the navigation guard's index), and
 * moves its own URL to the new address with the same tree, so `usePathname()` reads it and every
 * later router state writes it back. Passing Next's keys through would skip that, and the next
 * router update would put `/create` back. A null state would drop the guard's index.
 *
 * Returns whether the address changed: not when the address is no longer the new draft's.
 */
export function addressCreatedDraft(id: string, win: AddressWindow): boolean {
  const route = createRouteOf(win.location.pathname)
  // Only the new draft's routes, `/create` and `/create/publish`, are re-addressed.
  if (route?.draftId !== null) return false

  const path = createPaths(id)[route.step]
  win.history.replaceState(
    stateWithoutNext(win),
    '',
    `${path}${win.location.search}${win.location.hash}`,
  )
  return true
}

/** The key under which a `/create` entry records which new draft it showed. */
export const NEW_DRAFT_MARK_KEY = 'hux:newDraft'

/**
 * Records in the current history entry the id of the new draft written on it (the one minted for
 * its first save), so Back or Forward to the entry shows that draft, at its id, even after the
 * layout, the store or the page went (see `DraftRouteScope`). The history state outlives all of
 * them, a reload included. The address stays; the state is written as `addressCreatedDraft` writes
 * it, so Next and the navigation guard keep theirs.
 */
export function markNewDraftEntry(id: string, win: AddressWindow) {
  if (readNewDraftMark(win) === id) return
  const state = { ...stateWithoutNext(win), [NEW_DRAFT_MARK_KEY]: id }
  const { pathname, search, hash } = win.location
  win.history.replaceState(state, '', `${pathname}${search}${hash}`)
}

/** The id the current history entry records (see `markNewDraftEntry`), or `null`. */
export function readNewDraftMark(win: AddressWindow): string | null {
  const current: unknown = win.history.state
  if (typeof current !== 'object' || current === null) return null
  const mark = (current as Record<string, unknown>)[NEW_DRAFT_MARK_KEY]
  return typeof mark === 'string' ? mark : null
}

/** The current state without Next's own keys: see `addressCreatedDraft`. */
function stateWithoutNext(win: AddressWindow): Record<string, unknown> {
  const current: unknown = win.history.state
  const state: Record<string, unknown> = {}
  if (typeof current === 'object' && current !== null) {
    for (const [key, value] of Object.entries(current)) {
      if (key !== '__NA' && key !== '_N') state[key] = value
    }
  }
  return state
}
