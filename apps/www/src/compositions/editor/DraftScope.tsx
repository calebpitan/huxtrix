'use client'

import { type ReactNode, useEffect, useMemo, useState, useSyncExternalStore } from 'react'

import { type ImageSession, ImageSessionContext } from '@/components/images/image-session'

import {
  TextEditorContext,
  type TextEditorContextType,
  useTextEditorProvider,
} from './TextEditorProvider'
import type { DraftCopy, DraftCopySource } from './draft-store'
import { type LoadedDraft, copyFromLoaded } from './loaded-draft'

export interface DraftScopeProps {
  /** The stored draft's id, or `null` for the new draft of `/create`. */
  draftId: string | null
  /** The draft as the server sent it (`draft.get`), when it holds the draft. */
  loaded?: LoadedDraft
  /** A copy already in the editor's form, for tests and stories. `loaded` wins when both are set. */
  initial?: DraftCopy
  /**
   * This scope wraps the route's page. Its draft is the one the layout's readers act on (the
   * navigation guard, the publish request, the Post dialog). Set it on the page's scope only: an
   * app bar or sidebar scope mounts and unmounts on its own and must not move it.
   */
  page?: boolean
  children: ReactNode
}

/**
 * Opens a draft's session for the subtree: the page, the app bar or the sidebar of one route.
 * Each of a route's subtrees renders its own scope for the same id, and all of them read the one
 * session the provider holds. A different id is a different scope, mounted fresh.
 */
export function DraftScope({ draftId, loaded, initial, page, children }: DraftScopeProps) {
  const { store } = useTextEditorProvider()
  // The new draft starts over when the author asks for another: every scope of it remounts.
  const generation = useSyncExternalStore(
    store.subscribeNewDraft,
    store.getNewDraftGeneration,
    store.getNewDraftGeneration,
  )
  return (
    <DraftScopeSession
      key={draftId ?? `new:${generation}`}
      draftId={draftId}
      loaded={loaded}
      initial={initial}
      page={page}
    >
      {children}
    </DraftScopeSession>
  )
}

function sourceOf({ loaded, initial }: Pick<DraftScopeProps, 'loaded' | 'initial'>) {
  if (loaded) {
    // Read only if the store uses it: the body is turned into the editor's string once.
    return {
      revision: loaded.revision,
      read: () => copyFromLoaded(loaded),
    } satisfies DraftCopySource
  }
  return initial
}

function DraftScopeSession({ draftId, loaded, initial, page = false, children }: DraftScopeProps) {
  const { controller, store, activeRef, locks } = useTextEditorProvider()
  // Get-or-create, in render: the store notifies no one when it opens a session, so this is safe
  // to run twice (strict mode) or in a render React drops.
  const [session] = useState(() => store.open(draftId, sourceOf({ loaded, initial })))
  const snapshot = useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot)

  useEffect(() => {
    // Committed: a session taken over from the handover in render is this store's now.
    store.claim(session)
    return session.mountScope()
  }, [session, store])

  useEffect(() => {
    if (!page) return
    activeRef.current = session
    return () => {
      // Another page's scope may have mounted first (two pages mounted at once); keep its draft.
      if (activeRef.current === session) activeRef.current = null
    }
  }, [activeRef, page, session])

  const value = useMemo<TextEditorContextType>(
    () => ({
      controller,
      state: { mode: snapshot.mode },
      draft: snapshot.draft,
      draftRef: session.draftRef,
      session,
      // While this tab publishes the draft, no saved field changes from any scope.
      updateDraft: (partial) => {
        if (!locks.isLocked(session)) session.updateDraft(partial)
      },
      setContent: (body) => {
        if (!locks.isLocked(session)) session.setContent(body)
      },
      toggleMode: session.toggleMode,
      draftId: snapshot.draftId,
      revision: snapshot.revision,
      bodyIssue: snapshot.bodyIssue,
      scopeKey: draftId,
      contentEpoch: snapshot.contentEpoch,
    }),
    [controller, draftId, locks, session, snapshot],
  )

  // One object for the session's life; the layout's unmount ends the uploads behind it, and the
  // next use (strict mode's second mount) builds new ones.
  const images = session.images
  const imageSession = useMemo<ImageSession>(
    () => ({ images, canAdd: images !== null && snapshot.bodyIssue === null }),
    [images, snapshot.bodyIssue],
  )

  return (
    <TextEditorContext value={value}>
      <ImageSessionContext value={imageSession}>{children}</ImageSessionContext>
    </TextEditorContext>
  )
}
