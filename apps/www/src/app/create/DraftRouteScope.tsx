'use client'

import { type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from 'react'

import { usePathname, useRouter } from 'next/navigation'

import { DraftScope } from '@/compositions/editor/DraftScope'
import { useDraftStore } from '@/compositions/editor/TextEditorProvider'
import {
  type DraftCopySource,
  type DraftStore,
  NO_RECOVERY,
} from '@/compositions/editor/draft-store'
import { type LoadedDraft, copyFromLoaded } from '@/compositions/editor/loaded-draft'
import { decideCopy, getSavedRevisions } from '@/compositions/editor/saved-revisions'
import { useMounted } from '@/hooks/use-mounted'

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
 * - A stored draft whose session has nothing the copy may not, whose copy may be older than a save
 *   this tab sent: the page reads it again (`decideCopy`), then loads it.
 *
 * While the page reads the browser's recovery copy of a stored draft (#73, at most
 * `COPY_READ_BOUND_MS`), the server's copy is drawn read-only (`awaitingRecovery` on the session):
 * with no copy the scope's children mount once. A copy found decides (`DraftStore.takeRecovery`):
 * restored over the server's copy (the scope is drawn again with its text) or removed.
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
    // Keyed by the draft: another draft in the same place starts its own wait and its own latch.
    <StoredDraftRouteScope
      key={draftId}
      store={store}
      draftId={draftId}
      loaded={loaded}
      page={page}
    >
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
  const shown = store.get(null)
  const heldId = shown?.getSnapshot().draftId ?? null
  if (addressed === null) {
    if (draftOfEntry(store, recorded) !== null) return 'readdress'
    return heldId === null ? 'show' : 'start-over'
  }
  // The address of the new draft not answered yet: its first recovery copy moved it there (#73).
  const mintedId = heldId === null ? (shown?.saveQueue?.id ?? null) : null
  return heldId === addressed || mintedId === addressed ? 'show' : 'ask-server'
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
  // What the router says. The window can disagree two ways. On a push Next commits the route first
  // and moves the window after (its history effect): the window still shows the page left, and the
  // router is right. On a traversal the leave prompt holds, the window is ahead and the router has
  // not moved: nothing must be done. A render cannot tell them apart, so the window outside the
  // create routes makes the scope hold: it draws what it drew (on its first render, what the router
  // says), and its effect, which runs after Next's history effect, acts on the window's state.
  const routed = newDraftState(store, pathname, recorded)
  const outside = typeof window !== 'undefined' && createRouteOf(window.location.pathname) === null
  const state = outside ? 'hold' : routed
  const [drawn, setDrawn] = useState(routed === 'show')
  if (state !== 'hold' && (state === 'show') !== drawn) setDrawn(state === 'show')

  useEffect(() => {
    // Every scope of the new draft sees these; the first one acts, the others then read the
    // address it left (the pathname they were given may be the old one). What is true now, after
    // Next's history effect: `hold` while the window is outside the create routes.
    const now = () => newDraftState(store, window.location.pathname, readEntryMark())
    const current = now()
    // A render that saw the window acts only when it agrees (the next render will, if it does not):
    // the hydrating render, which reads no mark, never acts on one.
    if (state !== 'hold' && state !== current) return
    if (current === 'readdress') {
      const id = draftOfEntry(store, readEntryMark())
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
    if (current === 'start-over') {
      store.startNewDraft()
      return
    }
    if (current === 'ask-server' && page) router.replace(window.location.href)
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

/**
 * Whether the store's session of the draft has something the copy may not: unsaved changes, a
 * request of its own not answered yet, or a confirmed revision the tab's record asks no more than.
 * A session that has only what a copy gave it (opened a moment ago by the hydrating render or by
 * another scope in the same pass) is not held: it answers as the copy does, so every scope of the
 * draft reaches the same answer whatever order they render in.
 */
function holdsMoreThanCopy(store: DraftStore, draftId: string): boolean {
  const session = store.get(draftId)
  if (!session) return false
  if (session.hasUnsavedChanges) return true
  const decision = decideCopy(getSavedRevisions().get(draftId), session.getSnapshot().revision, 0)
  return decision.kind === 'load' || decision.kind === 'load-and-reset'
}

/**
 * `decideCopy`'s answer as a string, so the snapshot compares by value. A held session draws at
 * once (`DraftStore.open` keeps what it holds), but a newer copy still resets the record.
 */
function copyDecisionKey(
  store: DraftStore,
  draftId: string,
  revision: number,
  reads: number,
  lastAnswered: boolean,
): string {
  const decision = decideCopy(getSavedRevisions().get(draftId), revision, reads, lastAnswered)
  if (decision.kind === 'load' || decision.kind === 'load-and-reset') return decision.kind
  return holdsMoreThanCopy(store, draftId) ? 'load' : `${decision.kind}:${decision.delayMs}`
}

/** The decision a stored draft's scope loaded with, kept for the draft. */
interface LoadedOnce {
  draftId: string
  decision: 'load' | 'load-and-reset'
  revision: number
}

const noRecovery = () => NO_RECOVERY

/** The server's copy as `DraftScope` opens it (see `DraftScope`'s `sourceOf`). */
function sourceOfLoaded(loaded: LoadedDraft | undefined): DraftCopySource | undefined {
  if (!loaded) return undefined
  return { revision: loaded.revision, read: () => copyFromLoaded(loaded) }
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
  // The copy the page had when it sent its last read: a different one is that read's answer.
  const [readFrom, setReadFrom] = useState<LoadedDraft | undefined>(undefined)
  // The wait for the last read's answer has ended with no answer.
  const [waitEnded, setWaitEnded] = useState(false)
  const lastAnswered = waitEnded || (reads > 0 && loaded !== readFrom)
  // The copy now, for a read's timer: the copy it is read from is the one the page has when it goes.
  const currentRef = useRef(loaded)
  useEffect(() => {
    currentRef.current = loaded
  }, [loaded])
  const revision = loaded?.revision ?? 0
  // The server renders the copy and hydration draws what it sent; the client's render then decides.
  // The session the hydrating render opened from this copy is not held (`holdsMoreThanCopy`): when a
  // newer copy comes, no scope is mounted on it, and `DraftStore.open` takes the newer one in.
  // The scope decides only until it loads: the first `load` or `load-and-reset` after hydration is
  // kept for the draft, with the revision it loaded. From then on the record belongs to the save
  // queue alone: no reset after a save, no read again, never nothing drawn.
  const [loadedOnce, setLoadedOnce] = useState<LoadedOnce | null>(null)
  const latched = loadedOnce?.draftId === draftId ? loadedOnce : null
  const mounted = useMounted()
  // The recovery copy (#73): read from the first render, alongside the editor's chunk. The server
  // and the hydrating render have none. Meanwhile the server's copy stays drawn and read-only
  // (unless the session holds something of its own), and the scope does not latch.
  store.readRecovery(draftId)
  const recoveryRead = useSyncExternalStore(
    store.subscribeRecoveryReads,
    () => store.recoveryReadOf(draftId),
    noRecovery,
  )
  const awaitingRecovery =
    mounted && !latched && recoveryRead.kind === 'reading' && !holdsMoreThanCopy(store, draftId)
  const recovery =
    mounted && !awaitingRecovery ? store.takeRecovery(draftId, sourceOfLoaded(loaded)) : 'none'
  // A copy found decides over the tab's record: restored, or removed (the record goes with it).
  const fromRecovery =
    recovery === 'restored' ? 'load' : recovery === 'removed' && loaded ? 'load-and-reset' : null
  const live = useSyncExternalStore(
    subscribeRecord,
    () =>
      latched
        ? 'load'
        : (fromRecovery ?? copyDecisionKey(store, draftId, revision, reads, lastAnswered)),
    () => 'load',
  )
  // Not on the hydrating render: it draws what the server sent, before the client has decided.
  if (!latched && mounted && !awaitingRecovery && (live === 'load' || live === 'load-and-reset')) {
    setLoadedOnce({ draftId, decision: live, revision })
  }
  const decision = latched ? latched.decision : live

  useEffect(() => {
    // Once, at the moment of loading: the bound passed or a newer copy came.
    if (page && latched?.decision === 'load-and-reset') {
      getSavedRevisions().reset(latched.draftId, latched.revision)
    }
  }, [latched, page])

  useEffect(() => {
    // The restored copy saves now: its own request first, then the rest on what that confirms.
    if (page && recovery === 'restored') store.get(draftId)?.startRestore()
  }, [draftId, page, store, recovery])

  useEffect(() => {
    if (!page) return
    const [kind, delay] = decision.split(':')
    if (kind !== 'read-again' && kind !== 'await-answer') return
    const timer = setTimeout(() => {
      if (kind === 'await-answer') {
        setWaitEnded(true)
        return
      }
      setReads((count) => count + 1)
      setReadFrom(currentRef.current)
      router.refresh()
    }, Number(delay))
    return () => clearTimeout(timer)
  }, [decision, page, router])

  if (decision !== 'load' && decision !== 'load-and-reset') return null
  return (
    // Keyed by the restore: a scope drawn with the server's copy (the hydrating render) is drawn
    // again with the copy's text, its editor with it.
    <DraftScope
      key={recovery === 'restored' ? 'restored' : 'server'}
      draftId={draftId}
      loaded={loaded}
      page={page}
    >
      {children}
    </DraftScope>
  )
}
