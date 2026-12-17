'use client'

import { type ReactNode, useEffect, useMemo, useState, useSyncExternalStore } from 'react'

import {
  TextEditorContext,
  type TextEditorContextType,
  useTextEditorProvider,
} from './TextEditorProvider'
import { type DraftCopy, draftsEqual } from './draft-store'

export interface DraftScopeProps {
  /** The stored draft's id, or `null` for the new draft of `/create`. */
  draftId: string | null
  /** The server's copy, when it holds the draft. */
  initial?: DraftCopy
  children: ReactNode
}

/**
 * Opens a draft's session for the subtree: the page, the app bar or the sidebar of one route.
 * Each of a route's subtrees renders its own scope for the same id, and all of them read the one
 * session the provider holds. A different id is a different scope, mounted fresh.
 */
export function DraftScope({ draftId, initial, children }: DraftScopeProps) {
  return (
    <DraftScopeSession key={draftId ?? 'new'} draftId={draftId} initial={initial}>
      {children}
    </DraftScopeSession>
  )
}

function DraftScopeSession({ draftId, initial, children }: DraftScopeProps) {
  const { controller, store, activeRef } = useTextEditorProvider()
  // Get-or-create, in render: the store notifies no one when it opens a session, so this is safe
  // to run twice (strict mode) or in a render React drops.
  const [session] = useState(() => store.open(draftId, initial))
  const snapshot = useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot)

  useEffect(() => {
    const unmount = session.mountScope()
    activeRef.current = session
    return () => {
      unmount()
      if (activeRef.current === session && session.mountedScopes === 0) activeRef.current = null
    }
  }, [activeRef, session])

  const value = useMemo<TextEditorContextType>(
    () => ({
      controller,
      state: { mode: snapshot.mode },
      draft: snapshot.draft,
      draftRef: session.draftRef,
      saved: snapshot.savedDraft !== null && draftsEqual(snapshot.draft, snapshot.savedDraft),
      updateDraft: session.updateDraft,
      setContent: session.setContent,
      markSaved: session.markSaved,
      toggleMode: session.toggleMode,
      draftId: snapshot.draftId,
      revision: snapshot.revision,
      scopeKey: draftId,
    }),
    [controller, draftId, session, snapshot],
  )

  return <TextEditorContext value={value}>{children}</TextEditorContext>
}
