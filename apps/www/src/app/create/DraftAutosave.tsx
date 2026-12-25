'use client'

import { useEffect } from 'react'

import { useTRPCClient } from '@hux/trpc/react'

import { useActiveSessionRef, useDraftStore } from '@/compositions/editor/TextEditorProvider'
import {
  DRAFT_SAVE_LIMITS,
  browserQueueEnv,
  createDraftSaveTransport,
} from '@/compositions/editor/draft-save-transport'
import type { DraftSaving, DraftSession } from '@/compositions/editor/draft-store'
import { getSavedRevisions } from '@/compositions/editor/saved-revisions'

import { addressCreatedDraft, markNewDraftEntry, readNewDraftMark } from './draft-address'

/**
 * How long a draft's saves keep being retried after the author has left the create routes: the
 * queue's own backoff, for at most this long. Then it is dropped, and nothing tells the author
 * (they are on another page). See "Limits" in `docs/internal/drafts.md`.
 */
export const SAVE_AFTER_LEAVE_MS = 60_000

/** The part of the Navigation API used here; TypeScript's DOM types do not have it yet. */
interface EntryChangeTarget {
  addEventListener(type: 'currententrychange', listener: () => void): void
  removeEventListener(type: 'currententrychange', listener: () => void): void
}

function navigationOf(win: Window): EntryChangeTarget | undefined {
  if (!('navigation' in win)) return undefined
  const navigation: unknown = win.navigation
  if (typeof navigation !== 'object' || navigation === null) return undefined
  if (!('addEventListener' in navigation) || !('removeEventListener' in navigation))
    return undefined
  return navigation as EntryChangeTarget
}

/** Turns saving on for the create layout's drafts, in the browser, while the layout is mounted. */
export function DraftAutosave() {
  const store = useDraftStore()
  const client = useTRPCClient()
  const activeRef = useActiveSessionRef()

  useEffect(() => {
    // The page's new draft, saved while the location was another entry (Back with the leave prompt
    // open: the guard restores the entry only when the author stays). Its entry is addressed when
    // the location is that entry again: the one that records this draft's id. Not on `popstate`:
    // the navigation guard stops every pop it holds or undoes before other listeners see it. The
    // Navigation API's `currententrychange` fires for every traversal whatever a `popstate`
    // listener does; where the browser has no Navigation API, the draft's next confirmed save.
    let unaddressed: { session: DraftSession; id: string } | null = null
    const addressWhenBack = () => {
      if (!unaddressed) return
      if (activeRef.current !== unaddressed.session) {
        unaddressed = null
        return
      }
      if (readNewDraftMark(window) !== unaddressed.id) return
      if (addressCreatedDraft(unaddressed.id, window)) unaddressed = null
    }
    // After Next and the guard have handled the traversal: the restored entry is current then.
    let entryTimer: ReturnType<typeof setTimeout> | undefined
    const handleEntryChange = () => {
      clearTimeout(entryTimer)
      entryTimer = setTimeout(addressWhenBack, 0)
    }
    const navigation = navigationOf(window)
    navigation?.addEventListener('currententrychange', handleEntryChange)
    const unsubscribeSaved = store.subscribeSaved(addressWhenBack)

    const env = browserQueueEnv()
    const saving: DraftSaving = {
      transport: createDraftSaveTransport(client),
      env,
      limits: DRAFT_SAVE_LIMITS,
      record: getSavedRevisions(),
      newDraftId: () => env.newSaveId(),
      onCreated: (session, id) => {
        // Only the draft the page shows owns the address.
        if (activeRef.current !== session) return
        if (!addressCreatedDraft(id, window)) unaddressed = { session, id }
      },
      onMinted: (session, id) => {
        // The entry the draft is being written on: Back to it shows this draft.
        if (activeRef.current === session) markNewDraftEntry(id, window)
      },
      onFirstCopy: (session, id) => {
        // The browser holds the new draft under its id now (#73): a reload of that address finds
        // it, before its first save is answered or if it never is.
        if (activeRef.current !== session) return
        if (!addressCreatedDraft(id, window)) unaddressed = { session, id }
      },
    }
    store.enableSaving(saving)
    // A dropped draft (deleted) has no copy any more; copies older than 30 days go, every account's.
    const unsubscribeDrop = store.onDrop((id) => {
      void store.copies?.remove(id)
    })
    void store.copies?.prune()

    // The tab is closing or going to the background: send what is unsaved now. Every save goes
    // with keepalive first, so it completes if the page goes away. The recovery copy is written
    // first, in the same task, holding the request about to leave (never awaited).
    const handlePageHide = () => {
      store.writeCopiesNow()
      void store.flushAll()
    }
    const handleVisibilityChange = () => {
      if (document.visibilityState !== 'hidden') return
      store.writeCopiesNow()
      void store.flushAll()
    }
    window.addEventListener('pagehide', handlePageHide)
    document.addEventListener('visibilitychange', handleVisibilityChange)

    return () => {
      navigation?.removeEventListener('currententrychange', handleEntryChange)
      unsubscribeSaved()
      unsubscribeDrop()
      clearTimeout(entryTimer)
      window.removeEventListener('pagehide', handlePageHide)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      store.disableSaving(SAVE_AFTER_LEAVE_MS)
    }
  }, [activeRef, client, store])

  return null
}
