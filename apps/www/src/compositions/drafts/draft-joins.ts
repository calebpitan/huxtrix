'use client'

import type { DraftKey } from '@/compositions/editor/draft-store'

import type { DraftSavedEvent } from './draft-list'

/** What a delete does with this tab's sessions of the draft once the server has answered. */
export interface PausedSaving {
  /** The delete failed: the draft saves again as if nothing happened. */
  resume: () => void
  /** The draft is gone: every session of it is disposed and leaves the store; nothing saves it. */
  drop: () => void
}

/**
 * What the draft lists need from the autosave store (#71). Until it lands these are stubs: this
 * branch's store has no save queue, so nothing ever saves a draft on its own and each call has
 * nothing to do. The store's own calls replace them in part 2.
 */
export interface DraftListJoins {
  /** J1: start saving the draft held under `key` now, without waiting (a row was clicked). */
  saveNow: (key: DraftKey) => void
  /** J2: told after every confirmed save of any draft; returns the call that stops it. */
  subscribeSaved: (listener: (event: DraftSavedEvent) => void) => () => void
  /**
   * J3: stop this tab's saves of `id` and resolve once none is in flight, so the delete is sent
   * after any save already on the wire is answered. Resolves at once when no session holds it.
   */
  pauseSaving: (id: string) => Promise<PausedSaving>
}

const stubs: DraftListJoins = {
  saveNow: () => undefined,
  subscribeSaved: () => () => undefined,
  pauseSaving: () => Promise.resolve({ resume: () => undefined, drop: () => undefined }),
}

/** The joins with the draft store. Stubs until #71 is merged; see {@link DraftListJoins}. */
// eslint-disable-next-line @eslint-react/no-unnecessary-use-prefix -- part 2 (#71) reads the draft store from context here
export function useDraftListJoins(): DraftListJoins {
  return stubs
}
