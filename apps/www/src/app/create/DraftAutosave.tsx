'use client'

import { useEffect } from 'react'

import { useTRPCClient } from '@hux/trpc/react'

import { useActiveSessionRef, useDraftStore } from '@/compositions/editor/TextEditorProvider'
import {
  DRAFT_SAVE_LIMITS,
  browserQueueEnv,
  createDraftSaveTransport,
} from '@/compositions/editor/draft-save-transport'
import type { DraftSaving } from '@/compositions/editor/draft-store'
import { getSavedRevisions } from '@/compositions/editor/saved-revisions'

import { addressCreatedDraft, markNewDraftEntry } from './draft-address'

/**
 * How long a draft's saves keep being retried after the author has left the create routes: the
 * queue's own backoff, for at most this long. Then it is dropped, and nothing tells the author
 * (they are on another page). See "Limits" in `docs/internal/drafts.md`.
 */
export const SAVE_AFTER_LEAVE_MS = 60_000

/** Turns saving on for the create layout's drafts, in the browser, while the layout is mounted. */
export function DraftAutosave() {
  const store = useDraftStore()
  const client = useTRPCClient()
  const activeRef = useActiveSessionRef()

  useEffect(() => {
    const env = browserQueueEnv()
    const saving: DraftSaving = {
      transport: createDraftSaveTransport(client),
      env,
      limits: DRAFT_SAVE_LIMITS,
      record: getSavedRevisions(),
      newDraftId: () => env.newSaveId(),
      onCreated: (session, id) => {
        // Only the draft the page shows owns the address.
        if (activeRef.current === session) addressCreatedDraft(id, window)
      },
      onMinted: (session, id) => {
        // The entry the draft is being written on: Back to it shows this draft.
        if (activeRef.current === session) markNewDraftEntry(id, window)
      },
    }
    store.enableSaving(saving)

    // The tab is closing or going to the background: send what is unsaved now. Every save goes
    // with keepalive first, so it completes if the page goes away.
    const handlePageHide = () => {
      void store.flushAll()
    }
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') void store.flushAll()
    }
    window.addEventListener('pagehide', handlePageHide)
    document.addEventListener('visibilitychange', handleVisibilityChange)

    return () => {
      window.removeEventListener('pagehide', handlePageHide)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      store.disableSaving(SAVE_AFTER_LEAVE_MS)
    }
  }, [activeRef, client, store])

  return null
}
