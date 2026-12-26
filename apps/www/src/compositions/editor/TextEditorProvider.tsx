'use client'

import {
  type RefObject,
  createContext,
  use,
  useEffect,
  useState,
  useSyncExternalStore,
} from 'react'

import { useMounted } from '@/hooks/use-mounted'

import type { DraftBody } from './draft-body'
import { browserCopyBackend, createDraftCopies } from './draft-copies'
import { getTabHandover } from './draft-handover'
import { type DraftSaveStatus, isFinalStop } from './draft-save-queue'
import {
  type Draft,
  type DraftBodyIssue,
  type DraftEditorKind,
  type DraftKey,
  type DraftSession,
  DraftStore,
  type EditorMode,
  draftEditorId,
  initialDraft,
  isDraftOpenable,
} from './draft-store'
import { PublishLocks } from './publish-lock'
import { type PublishUploads, PublishUploadsContext } from './publish-uploads'
import { type ImageUploadDeps, browserUploadDeps, sessionImagesFactory } from './session-images'

export type { Draft, DraftKey, DraftType, DraftVisibility, EditorMode } from './draft-store'

interface EditorState {
  mode: EditorMode
}

/** What `useTextEditor()` returns: the draft of the nearest `DraftScope`, and its writers. */
export interface TextEditorContextType {
  controller: TextEditorController
  state: EditorState
  draft: Draft
  draftRef: RefObject<Draft>
  /** The session itself, for the save status and the flush. */
  session: DraftSession
  updateDraft: (partial: Partial<Draft>) => void
  setContent: (body: DraftBody) => void
  toggleMode: () => void
  /** The stored draft's id, or `null` for a draft the server does not hold yet. */
  draftId: string | null
  /** The stored row's revision; 0 when the server holds no row. */
  revision: number
  /**
   * Set when the stored body could not be opened: the editor shows a notice in its place, and the
   * body must never be saved over (it is not what the server holds).
   */
  bodyIssue: DraftBodyIssue | null
  /** The key the scope was opened with. Editor ids are built from it, never from `draftId`. */
  scopeKey: DraftKey
  /**
   * Raised each time the draft is replaced by a copy (the conflict's "Use the saved copy"), never
   * on an edit. The editors read their value once, so they are keyed by it.
   */
  contentEpoch: number
}

type Events = keyof EventHandlerMap
type Handler<Args extends unknown[]> = (...args: Args) => void
interface EventHandlerMap {
  save: []
  post: []
}

export class TextEditorController {
  private readonly registry = new Map<Events, CallableFunction>()

  handle<E extends Events>(event: E, handler: Handler<EventHandlerMap[E]>) {
    this.registry.set(event, handler)
  }

  save(): void {
    return void this.registry.get('save')?.()
  }

  post(): void {
    return void this.registry.get('post')?.()
  }
}

/**
 * The session of the route's page: set by the `DraftScope` marked `page` while it is mounted, `null`
 * otherwise. App bar and sidebar scopes never write it. For readers above every scope.
 */
export interface ActiveSessionRef {
  current: DraftSession | null
}

interface TextEditorProviderContextType {
  controller: TextEditorController
  store: DraftStore
  activeRef: ActiveSessionRef
  activeDraftRef: { readonly current: Draft }
  /** The drafts being published from this tab (see `publish-lock.ts`). */
  locks: PublishLocks
}

const TextEditorProviderContext = createContext<TextEditorProviderContextType | null>(null)

/** The scope's value. `DraftScope` provides it. */
export const TextEditorContext = createContext<TextEditorContextType | null>(null)

export function useTextEditorProvider() {
  const context = use(TextEditorProviderContext)
  if (!context) {
    throw new Error('A draft reader must be used within a <TextEditorProvider />')
  }
  return context
}

/** The draft of the nearest `DraftScope`. */
export function useTextEditor() {
  const context = use(TextEditorContext)
  if (!context) {
    throw new Error(
      'useTextEditor must be used within a <DraftScope /> in a <TextEditorProvider />',
    )
  }
  return context
}

/**
 * The save status of the nearest scope's draft: the one source of what the header says about
 * saving. A draft with no queue yet is `saved` when the server holds it and `new` otherwise. `null`
 * for a draft the page cannot open: it has no save status.
 */
export function useSaveStatus(): DraftSaveStatus | null {
  const { session } = useTextEditor()
  const snapshot = useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot)
  if (!isDraftOpenable(snapshot)) return null
  if (snapshot.save) return snapshot.save
  return snapshot.revision > 0
    ? { phase: 'saved', revision: snapshot.revision, unsaved: false }
    : { phase: 'new', revision: 0, unsaved: false }
}

/**
 * Whether the browser holds the nearest scope's latest text in its recovery copy (#73): see
 * `DraftSessionSnapshot.onDevice`.
 */
export function useOnDevice(): boolean {
  const { session } = useTextEditor()
  return useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot).onDevice
}

/** Whether this tab is publishing the nearest scope's draft, or has published it. */
export function useDraftPublishing(): boolean {
  const { session } = useTextEditor()
  const { locks } = useTextEditorProvider()
  useSyncExternalStore(locks.subscribe, locks.getVersion, locks.getVersion)
  return locks.isLocked(session)
}

/**
 * Whether the nearest scope's draft is read-only in the editors: this tab is publishing it (or
 * published it and has not left yet), or saving stopped for good because the draft was published
 * or deleted, or while the page reads the draft's recovery copy (`awaitingRecovery`). Selecting and
 * copying still work. A conflict is not final (#72 resolves it), so it
 * stays editable.
 */
export function useDraftReadOnly(): boolean {
  const status = useSaveStatus()
  const publishing = useDraftPublishing()
  const { session } = useTextEditor()
  const snapshot = useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot)
  // Not on the hydrating render: the server drew no read in progress.
  const mounted = useMounted()
  return publishing || (mounted && snapshot.awaitingRecovery) || isFinalStop(status)
}

/** The publish locks, for the publish flow and the composer. */
export function usePublishLocks(): PublishLocks {
  return useTextEditorProvider().locks
}

/** The store, for readers above every scope that act on every draft (the leave prompt). */
export function useDraftStore() {
  return useTextEditorProvider().store
}

/** The Plate editor id of the nearest scope's draft, for `kind`'s editor. */
export function useDraftEditorId(kind: DraftEditorKind) {
  return draftEditorId(kind, useTextEditor().scopeKey)
}

/** The controller, for readers above every scope (the layout's dialogs). */
export function useEditorController() {
  return useTextEditorProvider().controller
}

/**
 * The draft the page's scope shows, for handlers above every scope. Read `current` in a handler,
 * never in render: it does not re-render the reader. Holds the empty draft while no page scope is
 * mounted.
 */
export function useActiveDraftRef(): { readonly current: Draft } {
  return useTextEditorProvider().activeDraftRef
}

/** The session the page's scope shows, read in a handler like `useActiveDraftRef`. */
export function useActiveSessionRef(): ActiveSessionRef {
  return useTextEditorProvider().activeRef
}

interface TextEditorProviderProps {
  /** The signed-in account: its recovery copies (#73) are the only ones read or written. */
  userId?: string
  /** What image uploads are sent with; the browser's own when left out. Read on first use. */
  uploads?: () => ImageUploadDeps
  children: React.ReactNode
}

/**
 * Holds every draft the create routes open while the create layout stays mounted, and the
 * controller. A route reads a draft through `DraftScope`.
 */
export function TextEditorProvider({
  userId,
  uploads = browserUploadDeps,
  children,
}: TextEditorProviderProps) {
  // Made once per account: whoever renders the provider keys it by `userId`.
  const [value] = useState<TextEditorProviderContextType>(() => {
    const activeRef: ActiveSessionRef = { current: null }
    const locks = new PublishLocks()
    const copies =
      userId === undefined || typeof window === 'undefined'
        ? null
        : createDraftCopies({ backend: browserCopyBackend(), userId })
    return {
      controller: new TextEditorController(),
      store: new DraftStore({
        handover: getTabHandover(),
        copies,
        images: sessionImagesFactory(uploads),
        isLocked: (session) => locks.isLocked(session),
      }),
      activeRef,
      locks,
      activeDraftRef: {
        get current() {
          return activeRef.current?.draftRef.current ?? initialDraft
        },
      },
    }
  })

  // Uploads end with the layout: every PUT is aborted and every preview released. The images a
  // scope handed out stay usable: their next use (strict mode mounts twice) builds new ones.
  useEffect(() => () => value.store.dispose(), [value])

  // Publish waits for the draft's uploads through the store (`settleImages`).
  const [uploadsForPublish] = useState<PublishUploads>(() => ({
    settle: (draftId, signal) => value.store.settleImages(draftId, signal),
  }))

  return (
    <TextEditorProviderContext value={value}>
      <PublishUploadsContext value={uploadsForPublish}>{children}</PublishUploadsContext>
    </TextEditorProviderContext>
  )
}
