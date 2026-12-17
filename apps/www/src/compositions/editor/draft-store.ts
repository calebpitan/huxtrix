/**
 * The drafts the create routes hold in memory, one session per draft. No React here: the provider
 * owns one store for as long as the create layout stays mounted, and each route's `DraftScope`
 * opens the session of its draft. Nothing is kept at module level, so two providers (two tabs'
 * renders on one server, two tests) never share a session.
 *
 * Saving: once `enableSaving` has run (in the browser only), a session makes its save queue on the
 * first change to a saved field, and only then. A session whose stored body could not be opened
 * never makes one, so nothing ever saves it.
 */
import {
  DraftSaveQueue,
  type DraftSaveQueueOptions,
  type DraftSaveStatus,
  type FlushResult,
  type QueueEnv,
  type SaveTransport,
} from './draft-save-queue'
import { toSavedBody } from './saved-body'
import {
  NEW_DRAFT_FIELDS,
  SAVED_FIELDS,
  type SavedFieldName,
  type SavedFields,
} from './saved-fields'
import type { SavedRevisions } from './saved-revisions'

export type DraftType = 'post' | 'article'
export type DraftVisibility = 'everyone' | 'space'
export type EditorMode = 'edit' | 'preview'

export interface Draft {
  type: DraftType
  title: string
  subtitle: string
  body: string
  spaceId: string | null
  tags: string[]
  media: string[]
  coverUrl: string | null
  visibility: DraftVisibility
  rewardsEnabled: boolean
  scheduledAt: string | null
}

/** The draft's key in the store: its id, or `null` for the new draft of `/create`, never saved. */
export type DraftKey = string | null

/** The asset ids the stored draft holds. The editor's `coverUrl` and `media` are browser URLs. */
export interface StoredAssets {
  coverAssetId: string | null
  media: string[]
}

/** Why the stored body could not be shown in the editor. */
export type DraftBodyIssue = 'unreadable'

/** A draft as the server holds it, for a scope to open its session with. */
export interface DraftCopy {
  draft: Draft
  /** The stored row's revision. A newer copy has a higher one. */
  revision: number
  stored: StoredAssets
  bodyIssue: DraftBodyIssue | null
}

/**
 * A copy whose session form is built only if the store uses it: a loaded body is turned into the
 * editor's string once, not once per scope.
 */
export interface LazyDraftCopy {
  revision: number
  read: () => DraftCopy
}

export type DraftCopySource = DraftCopy | LazyDraftCopy

function readSource(source: DraftCopySource): DraftCopy {
  return 'read' in source ? source.read() : source
}

export interface DraftSessionSnapshot {
  readonly draftId: string | null
  readonly revision: number
  readonly draft: Draft
  /** The draft as last saved, or `null` when nothing is saved yet. */
  readonly savedDraft: Draft | null
  readonly mode: EditorMode
  readonly stored: StoredAssets
  readonly bodyIssue: DraftBodyIssue | null
  /** The save queue's status, or `null` while the session has no queue (nothing changed yet). */
  readonly save: DraftSaveStatus | null
}

export const initialDraft: Draft = {
  type: 'article',
  title: '',
  subtitle: '',
  body: '',
  spaceId: null,
  tags: [],
  media: [],
  coverUrl: null,
  visibility: 'everyone',
  rewardsEnabled: true,
  scheduledAt: null,
}

/** Which Plate editor shows a draft. */
export type DraftEditorKind = 'article' | 'post'

/**
 * The Plate editor id of a draft's editor, from the key its scope was opened with: a different
 * draft is always a different editor, and the outline finds the one it belongs to.
 */
export function draftEditorId(kind: DraftEditorKind, key: DraftKey) {
  return `${kind}:${key ?? 'new'}`
}

const NO_STORED_ASSETS: StoredAssets = { coverAssetId: null, media: [] }

export function snapshotDraft(draft: Draft): Draft {
  return { ...draft, tags: [...draft.tags], media: [...draft.media] }
}

export function draftsEqual(a: Draft, b: Draft) {
  return (
    a.type === b.type &&
    a.title === b.title &&
    a.subtitle === b.subtitle &&
    a.body === b.body &&
    a.spaceId === b.spaceId &&
    a.coverUrl === b.coverUrl &&
    a.visibility === b.visibility &&
    a.rewardsEnabled === b.rewardsEnabled &&
    a.scheduledAt === b.scheduledAt &&
    a.tags.length === b.tags.length &&
    a.tags.every((tag, index) => tag === b.tags[index]) &&
    a.media.length === b.media.length &&
    a.media.every((url, index) => url === b.media[index])
  )
}

function snapshotFrom(draftId: string | null, copy: DraftCopy | undefined): DraftSessionSnapshot {
  if (!copy) {
    return {
      draftId,
      revision: 0,
      draft: initialDraft,
      savedDraft: null,
      mode: 'edit',
      stored: NO_STORED_ASSETS,
      bodyIssue: null,
      save: null,
    }
  }
  return {
    draftId,
    revision: copy.revision,
    draft: copy.draft,
    // The server holds this copy: it is what the author last saved.
    savedDraft: snapshotDraft(copy.draft),
    mode: 'edit',
    stored: copy.stored,
    bodyIssue: copy.bodyIssue,
    save: null,
  }
}

function savedFieldEqual(name: SavedFieldName, a: Draft, b: Draft) {
  if (name !== 'tags') return a[name] === b[name]
  return a.tags.length === b.tags.length && a.tags.every((tag, index) => tag === b.tags[index])
}

function savedFieldsDiffer(a: Draft, b: Draft) {
  return SAVED_FIELDS.some((name) => !savedFieldEqual(name, a, b))
}

/**
 * The body as the save reads it: the editor's string parsed back to nodes, `[]` for the empty
 * string. `undefined` if the string is not JSON, which no editor writes: the body is then left as
 * the server holds it.
 */
function bodyNodes(body: string): unknown {
  if (body === '') return []
  try {
    return JSON.parse(body) as unknown
  } catch {
    return undefined
  }
}

function savedFieldsOf(draft: Draft): Omit<SavedFields, 'body'> {
  return {
    type: draft.type,
    title: draft.title,
    subtitle: draft.subtitle,
    spaceId: draft.spaceId,
    tags: [...draft.tags],
    visibility: draft.visibility,
    rewardsEnabled: draft.rewardsEnabled,
  }
}

/** What the store needs to save: given by `enableSaving`, in the browser. */
export interface DraftSaving {
  transport: SaveTransport
  env: QueueEnv
  limits: Pick<DraftSaveQueueOptions, 'bodyLimits' | 'keepaliveMaxBytes'>
  record?: SavedRevisions
  /** A new draft's id: a ULID, upper case */
  newDraftId: () => string
  /** A session of the new draft was saved for the first time, as `id` */
  onCreated?: (session: DraftSession, id: string) => void
}

/** How the author leaves: the tab goes away, or the page navigates out of the create routes. */
export type LeaveKind = 'close' | 'navigate'

/** What a session asks of its store. */
interface SessionHost {
  saving(): DraftSaving | null
  created(session: DraftSession, id: string): void
}

const NO_HOST: SessionHost = { saving: () => null, created: () => undefined }

/**
 * One draft held in memory: an external store for `useSyncExternalStore`, with the writers the
 * editor uses. A write notifies the scopes reading it.
 */
export class DraftSession {
  private snapshot: DraftSessionSnapshot
  private readonly listeners = new Set<() => void>()
  private mounted = 0
  private everCommitted = false

  /**
   * The latest draft, written as soon as it changes, before any render. For handlers that run
   * between a write and the next render.
   */
  readonly draftRef: { current: Draft }

  /** The key the store holds the session under. */
  readonly key: DraftKey

  private readonly host: SessionHost
  private queue: DraftSaveQueue | null = null
  private unsubscribeQueue: (() => void) | undefined

  constructor(key: DraftKey, copy: DraftCopy | undefined, host: SessionHost = NO_HOST) {
    this.key = key
    this.host = host
    this.snapshot = snapshotFrom(key, copy)
    this.draftRef = { current: this.snapshot.draft }
  }

  /**
   * The session's save queue, or `null` while it has none: before the first change to a saved
   * field, while saving is not enabled (on the server), and always for a body the editor could not
   * open. Every save path (the autosave, the Save draft button, the flush on leave) goes through
   * here, so a `bodyIssue` session is never saved by any of them.
   */
  get saveQueue(): DraftSaveQueue | null {
    if (this.snapshot.bodyIssue) return null
    return this.queue
  }

  /**
   * Whether leaving now would lose a saved field's change: `close` when the tab goes away (see
   * `DraftSaveQueue.leaveRisk`), `navigate` when the author leaves the create routes and the page
   * stays (see `DraftSaveQueue.sendBlocked`). A body the editor could not open is never saved, so
   * any change to that draft is lost either way.
   */
  leaveRisk(kind: LeaveKind): boolean {
    if (this.snapshot.bodyIssue) return this.hasUnsavedChanges
    const queue = this.saveQueue
    if (!queue) return false
    return kind === 'close' ? queue.leaveRisk() : queue.sendBlocked()
  }

  /** The bytes a leave would send for this session; 0 when nothing would be. */
  pendingBytes(): number {
    return this.saveQueue?.pendingBytes() ?? 0
  }

  /** Sends what is unsaved now, if anything, and reports how that went. */
  flush(
    options: { timeoutMs?: number } = {},
  ): Promise<FlushResult | { ok: false; reason: 'body-issue' }> {
    if (this.snapshot.bodyIssue) {
      return Promise.resolve(
        this.hasUnsavedChanges ? { ok: false, reason: 'body-issue' } : { ok: true },
      )
    }
    return this.saveQueue?.flush(options) ?? Promise.resolve({ ok: true })
  }

  /** Drops the queue for good: see `DraftSaveQueue.dispose`. The next change makes a new one. */
  disposeQueue() {
    this.unsubscribeQueue?.()
    this.unsubscribeQueue = undefined
    this.queue?.dispose()
    this.queue = null
  }

  private ensureQueue(): DraftSaveQueue | null {
    if (this.snapshot.bodyIssue) return null
    if (this.queue) return this.queue
    const saving = this.host.saving()
    if (!saving) return null

    const { draftId, revision, savedDraft } = this.snapshot
    const confirmedFrom = revision > 0 && savedDraft ? savedDraft : null
    // The loaded copy's body, in the form a save compares: what the server sent, read back.
    const confirmedBody = confirmedFrom
      ? toSavedBody(bodyNodes(confirmedFrom.body), saving.limits.bodyLimits)
      : null
    const confirmed: SavedFields = confirmedFrom
      ? {
          ...savedFieldsOf(confirmedFrom),
          body: confirmedBody?.kind === 'body' ? confirmedBody.value : [],
        }
      : { ...NEW_DRAFT_FIELDS, tags: [] }

    const queue = new DraftSaveQueue({
      // A new draft's id is minted here, once; the session takes it when the server confirms it.
      draftId: draftId ?? saving.newDraftId(),
      revision,
      confirmed,
      read: () => {
        const draft = this.draftRef.current
        return { fields: savedFieldsOf(draft), body: bodyNodes(draft.body) }
      },
      transport: saving.transport,
      env: saving.env,
      ...saving.limits,
      record: saving.record,
      onSaved: this.handleSaved,
    })
    this.queue = queue
    this.unsubscribeQueue = queue.subscribe(this.handleQueueStatus)
    return queue
  }

  private readonly handleSaved = (answer: { id: string; revision: number; created: boolean }) => {
    const wasNew = this.snapshot.draftId === null
    this.set({ draftId: answer.id, revision: answer.revision })
    if (wasNew) this.host.created(this, answer.id)
  }

  private readonly handleQueueStatus = () => {
    const queue = this.queue
    if (!queue) return
    const save = queue.getStatus()
    // Settled: what the editor holds is what the server holds, for every saved field.
    this.set(save.unsaved ? { save } : { save, savedDraft: snapshotDraft(this.draftRef.current) })
  }

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  readonly getSnapshot = (): DraftSessionSnapshot => this.snapshot

  /** Whether a scope for this draft has ever committed. */
  get committed() {
    return this.everCommitted
  }

  /** How many scopes for this draft are mounted now. */
  get mountedScopes() {
    return this.mounted
  }

  /**
   * Whether a saved field differs from what the server holds (or from empty, before any save). The
   * queue answers while it exists; the cover and the gallery are not saved fields until #76.
   */
  get hasUnsavedChanges() {
    const queue = this.saveQueue
    if (queue) return !queue.isSettled()
    const { draft, savedDraft } = this.snapshot
    return savedFieldsDiffer(draft, savedDraft ?? initialDraft)
  }

  /** Called by a scope's effect when it mounts. Returns the call for its cleanup. */
  readonly mountScope = () => {
    this.mounted += 1
    this.everCommitted = true
    return () => {
      this.mounted -= 1
    }
  }

  readonly updateDraft = (partial: Partial<Draft>) => {
    const previous = this.draftRef.current
    const next = { ...previous, ...partial }
    this.draftRef.current = next
    this.set({ draft: next })

    const changed = SAVED_FIELDS.filter(
      (name) => name in partial && !savedFieldEqual(name, previous, next),
    )
    if (changed.length === 0) return
    const queue = this.ensureQueue()
    if (!queue) return
    for (const name of changed) queue.markChanged(name)
  }

  readonly setContent = (body: string) => {
    this.updateDraft({ body })
  }

  readonly toggleMode = () => {
    this.set({ mode: this.snapshot.mode === 'edit' ? 'preview' : 'edit' })
  }

  /**
   * Replaces the session with `copy`, in place, without notifying: only the store calls it, and
   * only when no scope reads the session (see {@link DraftStore.open}).
   */
  loadSilently(copy: DraftCopy) {
    // Only called while nothing is unsaved: the queue holds nothing, and the next change makes a
    // queue confirmed at the copy's revision.
    this.unsubscribeQueue?.()
    this.unsubscribeQueue = undefined
    this.queue?.dispose()
    this.queue = null
    this.snapshot = snapshotFrom(this.snapshot.draftId, copy)
    this.draftRef.current = this.snapshot.draft
  }

  private set(partial: Partial<DraftSessionSnapshot>) {
    this.snapshot = { ...this.snapshot, ...partial }
    for (const listener of this.listeners) listener()
  }
}

/**
 * Every draft session of one create layout, by draft key. Read in render (a lazy `useState`
 * initialiser): `open` creates or returns a session and notifies no one.
 */
export class DraftStore {
  private readonly sessions = new Map<DraftKey, DraftSession>()
  private saving: DraftSaving | null = null
  private newDraftGeneration = 0
  private readonly newDraftListeners = new Set<() => void>()

  private readonly host: SessionHost = {
    saving: () => this.saving,
    created: (session, id) => {
      // The session is now also the draft at its id: `/create/<id>` and its publish step open it.
      if (!this.sessions.has(id)) this.sessions.set(id, session)
      this.saving?.onCreated?.(session, id)
    },
  }

  /** Lets sessions save from now on. The browser calls it once the transport exists. */
  enableSaving(saving: DraftSaving) {
    this.saving = saving
  }

  /**
   * Stops saving. Each queue with something unsaved gets one more flush and keeps retrying with
   * its backoff for at most `retryForMs`, then is disposed; a settled queue is disposed at once.
   * Nobody is told how those end: the author is on another page.
   */
  disableSaving(retryForMs: number) {
    this.saving = null
    for (const session of this.uniqueSessions()) {
      const queue = session.saveQueue
      if (!queue || queue.isSettled()) {
        session.disposeQueue()
        continue
      }
      // Called only after both consts below exist: by the listener or by the timer.
      const finish = () => {
        clearTimeout(deadline)
        unsubscribe()
        session.disposeQueue()
      }
      const unsubscribe = queue.subscribe(() => {
        const status = queue.getStatus()
        if (!status.unsaved || status.phase === 'stopped') finish()
      })
      const deadline = setTimeout(finish, retryForMs)
      void queue.flush()
    }
  }

  /** Each session once: a saved new draft is held under `null` and under its id. */
  private uniqueSessions(): DraftSession[] {
    return [...new Set(this.sessions.values())]
  }

  /**
   * Whether leaving now would lose work in any session: one session's own risk, or, when the tab
   * closes, every pending request together over the keepalive budget they share.
   */
  leaveRisk(kind: LeaveKind): boolean {
    const sessions = this.uniqueSessions()
    if (sessions.some((session) => session.leaveRisk(kind))) return true
    if (kind === 'navigate') return false
    const budget = this.saving?.limits.keepaliveMaxBytes
    if (budget === undefined) return false
    const total = sessions.reduce((sum, session) => sum + session.pendingBytes(), 0)
    return total > budget
  }

  /** Whether any session has a saved field's change the server does not hold yet. */
  hasUnsavedWork(): boolean {
    return this.uniqueSessions().some((session) => session.hasUnsavedChanges)
  }

  /** Flushes every session; the first failure, or ok when all of them are saved. */
  async flushAll(options: { timeoutMs?: number } = {}) {
    const results = await Promise.all(
      this.uniqueSessions().map((session) => session.flush(options)),
    )
    return results.find((result) => !result.ok) ?? ({ ok: true } as const)
  }

  /** Bumped when the new draft of `/create` starts over; scopes of the new draft key on it. */
  readonly subscribeNewDraft = (listener: () => void) => {
    this.newDraftListeners.add(listener)
    return () => {
      this.newDraftListeners.delete(listener)
    }
  }

  readonly getNewDraftGeneration = () => this.newDraftGeneration

  /**
   * The author asked for a new draft while the session under `null` already has an id: it stays
   * under its id (with its queue), and the next `open(null)` makes an empty one.
   */
  startNewDraft() {
    this.sessions.delete(null)
    this.newDraftGeneration += 1
    for (const listener of this.newDraftListeners) listener()
  }

  /**
   * The session of `key`, created from `source` when there is none. A held session loads `source`
   * only when nothing can be lost: no scope is mounted, it has no unsaved change, and the copy's
   * revision is higher than the session's. That covers a session no scope has committed yet (a
   * render React dropped: nothing mounted it, nothing was typed) and one every scope has left.
   *
   * A copy of the same revision is the same draft: the session keeps the object it has, so two
   * scopes that each received the copy render nothing twice. A session a scope shows, or one with
   * unsaved changes, keeps what it holds whatever the revision. A lazy source is read only when it
   * is used.
   */
  open(key: DraftKey, source?: DraftCopySource): DraftSession {
    const held = this.sessions.get(key)
    if (!held) {
      const session = new DraftSession(key, source && readSource(source), this.host)
      this.sessions.set(key, session)
      return session
    }
    if (!source) return held

    const newer = source.revision > held.getSnapshot().revision
    if (newer && held.mountedScopes === 0 && !held.hasUnsavedChanges) {
      held.loadSilently(readSource(source))
    }
    return held
  }

  get(key: DraftKey): DraftSession | undefined {
    return this.sessions.get(key)
  }
}
