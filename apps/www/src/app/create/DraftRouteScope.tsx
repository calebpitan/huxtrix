'use client'

import { type ReactNode, useEffect, useState, useSyncExternalStore } from 'react'

import { usePathname, useRouter } from 'next/navigation'

import { DraftScope } from '@/compositions/editor/DraftScope'
import { useDraftStore } from '@/compositions/editor/TextEditorProvider'
import type { DraftStore } from '@/compositions/editor/draft-store'
import type { LoadedDraft } from '@/compositions/editor/loaded-draft'
import { decideCopy, getSavedRevisions } from '@/compositions/editor/saved-revisions'

import { addressCreatedDraft, readNewDraftMark } from './draft-address'
import { createPaths, createRouteOf } from './paths'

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

function subscribeEntry(listener: () => void) {
  window.addEventListener('popstate', listener)
  return () => {
    window.removeEventListener('popstate', listener)
  }
}

const readEntryMark = () => readNewDraftMark(window)
const noEntryMark = () => null

/**
 * The id the current history entry records (see `markNewDraftEntry`), through
 * `useSyncExternalStore`: `null` on the server and while hydrating, so the first client render is
 * the server's, then the entry's. A pop re-reads it; so does every render.
 */
function useEntryMark(): string | null {
  return useSyncExternalStore(subscribeEntry, readEntryMark, noEntryMark)
}

/**
 * The draft this `/create` entry was written on, when it is not the new draft shown now unsaved:
 * `recorded`, the id the entry records. `null` for an entry that records none (the "+", a typed
 * `/create`).
 */
function draftOfEntry(store: DraftStore, recorded: string | null): string | null {
  if (recorded === null) return null
  const shown = store.get(null)
  const snapshot = shown?.getSnapshot()
  // The new draft shown now is this entry's, still without its id: it shows as it is.
  if (snapshot?.draftId === null && shown?.saveQueue?.id === recorded) return null
  return recorded
}

/**
 * What the new draft's scope does at `pathname`:
 *
 * - `show` the new draft.
 * - `readdress`: Back (or Forward) to a `/create` entry a draft was written on, which is not the
 *   new draft shown now unsaved: the author pressed Next or left before its first save was
 *   answered, so the save did not address this entry. The entry moves to that draft's address, and
 *   the rules of that address apply: the store's session, the handed-over one, or the server's
 *   (the stored draft, or a deleted or published one).
 * - `start-over`: the author asked for a new draft (the "+") after the new one was saved.
 * - `ask-server`: a draft's address the new draft does not hold: the server checks the id.
 * - `hold`: `pathname` is not a create route (the window left the routes while the leave prompt
 *   holds the page, or the layout is going): the scope keeps what it shows and does nothing.
 */
function newDraftState(store: DraftStore, pathname: string, recorded: string | null) {
  const route = createRouteOf(pathname)
  if (route === null) return 'hold'
  const addressed = route.draftId
  const heldId = store.get(null)?.getSnapshot().draftId ?? null
  if (addressed === null) {
    if (draftOfEntry(store, recorded) !== null) return 'readdress'
    return heldId === null ? 'show' : 'start-over'
  }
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
  const recorded = useEntryMark()
  // The router's pathname, unless the window is outside the create routes: then nothing is done.
  const outside = typeof window !== 'undefined' && createRouteOf(window.location.pathname) === null
  const state = outside ? 'hold' : newDraftState(store, pathname, recorded)
  // What the scope drew last, kept while it holds.
  const [drawn, setDrawn] = useState(state === 'show')
  if (state !== 'hold' && (state === 'show') !== drawn) setDrawn(state === 'show')

  useEffect(() => {
    // Every scope of the new draft sees these; the first one acts, the others then read the
    // address it left (the pathname they were given may be the old one).
    if (state === 'hold') return
    const now = () => newDraftState(store, window.location.pathname, readEntryMark())
    if (state === 'readdress') {
      const id = draftOfEntry(store, recorded)
      if (id === null || !page) return
      if (!store.holds(id)) {
        // The server's copy decides (the stored draft, a free id, a deleted or published one): a
        // navigation, which moves the address through the router and asks the server at once. It
        // needs nothing of Next's history patch, which a full load installs after this effect.
        const step = createRouteOf(window.location.pathname)?.step ?? 'edit'
        router.replace(`${createPaths(id)[step]}${window.location.search}${window.location.hash}`)
        return
      }
      // The store or the handover holds it: moved silently, as a first save moves it. After this
      // commit's effects, so the router's own effect has patched `history` first.
      const timer = setTimeout(() => {
        if (now() === 'readdress') addressCreatedDraft(id, window)
      }, 0)
      return () => clearTimeout(timer)
    }
    if (state === 'start-over') {
      if (now() === 'start-over') store.startNewDraft()
      return
    }
    if (state === 'ask-server' && page) router.replace(window.location.href)
  }, [page, pathname, recorded, router, state, store])

  if (state === 'hold' ? !drawn : state !== 'show') return null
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
