'use client'

import { type ReactNode, useEffect, useState, useSyncExternalStore } from 'react'

import { usePathname, useRouter } from 'next/navigation'

import { DraftScope } from '@/compositions/editor/DraftScope'
import { useDraftStore } from '@/compositions/editor/TextEditorProvider'
import type { DraftStore } from '@/compositions/editor/draft-store'
import type { LoadedDraft } from '@/compositions/editor/loaded-draft'
import { decideCopy, getSavedRevisions } from '@/compositions/editor/saved-revisions'

import { createRouteOf } from './paths'

export interface DraftRouteScopeProps {
  /** The route's draft id, as the route checked it; `null` on `/create` and `/create/publish`. */
  draftId: string | null
  /** The draft as the server sent it, when it holds the draft. */
  loaded?: LoadedDraft
  /** This scope wraps the route's page (see `DraftScope`). It alone asks the server again. */
  page?: boolean
  children: ReactNode
}

/**
 * A create route's `DraftScope`, drawn only once its session is the right one. Until then it draws
 * nothing, so the author never types into an editor about to be replaced:
 *
 * - On `/create`, after the new draft was saved: the author asked for a new draft. The saved one
 *   stays in the store under its id, and the scope starts an empty one.
 * - The new draft's scope at a draft's address (Back to the entry its first save re-addressed)
 *   when the store does not hold that draft as the new one: the page asks the server for the
 *   address, which checks the id.
 * - A draft the store does not hold yet, whose copy may be older than a save this tab sent: the
 *   page reads it again (`decideCopy`), then loads it.
 */
export function DraftRouteScope({ draftId, loaded, page = false, children }: DraftRouteScopeProps) {
  const store = useDraftStore()
  const pathname = usePathname()

  if (draftId === null) {
    return (
      <NewDraftRouteScope store={store} pathname={pathname} page={page}>
        {children}
      </NewDraftRouteScope>
    )
  }

  return (
    <StoredDraftRouteScope store={store} draftId={draftId} loaded={loaded} page={page}>
      {children}
    </StoredDraftRouteScope>
  )
}

interface NewDraftRouteScopeProps {
  store: DraftStore
  pathname: string
  page: boolean
  children: ReactNode
}

/** What the new draft's scope does at `pathname`. */
function newDraftState(store: DraftStore, pathname: string) {
  const addressed = createRouteOf(pathname)?.draftId ?? null
  const heldId = store.get(null)?.getSnapshot().draftId ?? null
  if (addressed === null) return heldId === null ? 'show' : 'start-over'
  return heldId === addressed ? 'show' : 'ask-server'
}

function NewDraftRouteScope({ store, pathname, page, children }: NewDraftRouteScopeProps) {
  const router = useRouter()
  // Read so that starting over draws the new draft's scope again.
  useSyncExternalStore(
    store.subscribeNewDraft,
    store.getNewDraftGeneration,
    store.getNewDraftGeneration,
  )
  const state = newDraftState(store, pathname)

  useEffect(() => {
    if (state === 'start-over') {
      // Every scope of the new draft sees it; the first one starts over, the others then show.
      if (newDraftState(store, pathname) === 'start-over') store.startNewDraft()
      return
    }
    if (state === 'ask-server' && page) router.replace(window.location.href)
  }, [page, pathname, router, state, store])

  if (state !== 'show') return null
  return (
    <DraftScope draftId={null} page={page}>
      {children}
    </DraftScope>
  )
}

interface StoredDraftRouteScopeProps {
  store: DraftStore
  draftId: string
  loaded?: LoadedDraft
  page: boolean
  children: ReactNode
}

/** `decideCopy`'s answer as a string, so the snapshot compares by value. */
function copyDecisionKey(draftId: string, revision: number, reads: number): string {
  const decision = decideCopy(getSavedRevisions().get(draftId), revision, reads)
  return decision.kind === 'read-again' ? `read-again:${decision.delayMs}` : decision.kind
}

function subscribeRecord(listener: () => void) {
  return getSavedRevisions().subscribe(listener)
}

function StoredDraftRouteScope({
  store,
  draftId,
  loaded,
  page,
  children,
}: StoredDraftRouteScopeProps) {
  const router = useRouter()
  const [reads, setReads] = useState(0)
  const revision = loaded?.revision ?? 0
  // A held session keeps what it holds whatever the copy (see `DraftStore.open`): nothing to wait for.
  const held = store.get(draftId) !== undefined
  const decision = useSyncExternalStore(
    subscribeRecord,
    () => (held ? 'load' : copyDecisionKey(draftId, revision, reads)),
    () => 'load',
  )

  useEffect(() => {
    if (!page) return
    if (decision === 'load-and-reset') {
      getSavedRevisions().reset(draftId, revision)
      return
    }
    if (!decision.startsWith('read-again:')) return
    const timer = setTimeout(
      () => {
        setReads((count) => count + 1)
        router.refresh()
      },
      Number(decision.slice('read-again:'.length)),
    )
    return () => clearTimeout(timer)
  }, [decision, draftId, page, revision, router])

  if (decision !== 'load' && decision !== 'load-and-reset') return null
  return (
    <DraftScope draftId={draftId} loaded={loaded} page={page}>
      {children}
    </DraftScope>
  )
}
