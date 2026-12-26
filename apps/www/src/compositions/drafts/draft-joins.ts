'use client'

import { useMemo } from 'react'

import { useDraftStore } from '@/compositions/editor/TextEditorProvider'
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
 * What the draft lists need from the autosave store (#71), each the store's own call. The lists
 * reach the store only through these, so a test of a list can tell which join it relies on.
 */
export interface DraftListJoins {
  /**
   * J1: start saving the draft held under `key` now, without waiting (a row or the Drafts link was
   * followed): the change being typed is sent first, not after the save delay.
   */
  saveNow: (key: DraftKey) => void
  /** J2: told synchronously after every confirmed save of any draft; returns the unsubscribe. */
  subscribeSaved: (listener: (event: DraftSavedEvent) => void) => () => void
  /**
   * J3: stop this tab's saves of `id` and resolve once none is in flight (at most the request
   * timeout), so the delete is sent after any save already on the wire is answered. Resolves at
   * once when no session holds it, and never rejects.
   */
  pauseSaving: (id: string) => Promise<PausedSaving>
}

/** The joins with the create layout's draft store. */
export function useDraftListJoins(): DraftListJoins {
  const store = useDraftStore()
  return useMemo<DraftListJoins>(
    () => ({
      saveNow: (key) => {
        void store.get(key)?.saveQueue?.flush()
      },
      subscribeSaved: (listener) => store.subscribeSaved(listener),
      pauseSaving: (id) => store.pauseSaving(id),
    }),
    [store],
  )
}
