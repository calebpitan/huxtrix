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
import type { ImageListing, ImageRef, SessionImages } from '@/lib/uploads/images'

import {
  type KeptCopyFields,
  type SavedCopy,
  confirmedOfCopy,
  copyMatches,
  readSavedCopy,
} from './conflict-copy'
import { type DraftBody, draftBodiesEqual, draftBodyNodes } from './draft-body'
import { type CopyRead, type DraftCopies, type RecoveryCopy, copyHolds } from './draft-copies'
import { type CopyGate, type CopyGates, DraftCopyWriter } from './draft-copy-writer'
import {
  DraftSaveQueue,
  type DraftSaveQueueOptions,
  type DraftSaveStatus,
  type FlushResult,
  type QueueEnv,
  REQUEST_TIMEOUT_MS,
  type SaveTransport,
  type SavedAnswer,
  type StopReason,
} from './draft-save-queue'
import {
  type ImageLeaveRisk,
  type LiveImages,
  type SettledImages,
  type ShownUpload,
  type UploadState,
  liveImages,
} from './live-images'
import { toSavedBody } from './saved-body'
import {
  NEW_DRAFT_FIELDS,
  SAVED_FIELDS,
  type SavedFieldName,
  type SavedFields,
  type SavedFieldsWithoutBody,
} from './saved-fields'
import { bodyUploadIds, savedBodyNodes, savedCoverOf, savedMediaOf } from './saved-images'
import type { SavedRevisions } from './saved-revisions'

export type DraftType = 'post' | 'article'
export type DraftVisibility = 'everyone' | 'space'
export type EditorMode = 'edit' | 'preview'

export interface Draft {
  type: DraftType
  title: string
  subtitle: string
  /** The editor's value, or its JSON string: see `draft-body.ts`. Never serialised per change. */
  body: DraftBody
  spaceId: string | null
  tags: string[]
  /** The gallery of a post, in order: references, never addresses */
  media: ImageRef[]
  cover: DraftCover | null
  visibility: DraftVisibility
  rewardsEnabled: boolean
  scheduledAt: string | null
}

/**
 * The cover: a stored asset, or an upload of this session. An upload that replaces a stored cover
 * keeps that cover's id in `replaces`: saves keep it until the upload is ready, and removing an
 * upload that never finished brings it back.
 */
export type DraftCover =
  | { readonly assetId: string }
  | { readonly uploadId: string; readonly replaces: string | null }

/** Whether two references name the same image */
export function sameRef(a: ImageRef | null, b: ImageRef | null): boolean {
  if (a === null || b === null) return a === b
  if ('assetId' in a) return 'assetId' in b && a.assetId === b.assetId
  return 'uploadId' in b && a.uploadId === b.uploadId
}

/** The draft's key in the store: its id, or `null` for the new draft of `/create`, never saved. */
export type DraftKey = string | null

/** The asset ids the stored draft holds, as the server last answered them */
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
  /**
   * The draft's ready images as the server listed them, for the session's images to resolve stored
   * ids against. `null` when they could not be read; left out, the draft's images are unknown.
   */
  images?: ImageListing | null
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
  /**
   * Raised each time the session's draft is replaced by a copy (`replaceWithCopy`, `loadSilently`),
   * and never on an edit. The editors read their value once, so they are keyed by it: a new value
   * is a new editor.
   */
  readonly contentEpoch: number
  /**
   * The browser holds the latest text the server does not: the recovery copy (#73) was written and
   * nothing changed since. `false` with no store, after a failed write, and once the server holds it.
   */
  readonly onDevice: boolean
  /**
   * This page is reading the draft's recovery copy (#73, at most `COPY_READ_BOUND_MS`): the
   * server's copy is drawn, and nothing can change it until the read answers (`updateDraft` drops
   * the change; the editors are read-only, see `useDraftReadOnly`). Never for a session holding
   * changes of its own.
   */
  readonly awaitingRecovery: boolean
}

/**
 * Builds a session's images: the resolver and its uploads. The store's owner passes one, since it
 * holds the transport; without one a session has no images, and nothing offers an upload.
 */
export type SessionImagesFactory = (options: {
  session: DraftSession
  listing: ImageListing | null
  /** An upload became ready: what a save writes for the field that shows it changed */
  onReady: (uploadId: string) => void
}) => SessionImages

export const initialDraft: Draft = {
  type: 'article',
  title: '',
  subtitle: '',
  body: '',
  spaceId: null,
  tags: [],
  media: [],
  cover: null,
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
    sameRef(a.cover, b.cover) &&
    a.visibility === b.visibility &&
    a.rewardsEnabled === b.rewardsEnabled &&
    a.scheduledAt === b.scheduledAt &&
    a.tags.length === b.tags.length &&
    a.tags.every((tag, index) => tag === b.tags[index]) &&
    a.media.length === b.media.length &&
    a.media.every((ref, index) => sameRef(ref, b.media[index] ?? null))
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
      contentEpoch: 0,
      onDevice: false,
      awaitingRecovery: false,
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
    contentEpoch: 0,
    onDevice: false,
    awaitingRecovery: false,
  }
}

/** How many times a failed read of the draft's images is tried again (`relistImages`) */
const RELIST_RETRIES = 3

/** The wait before try `failures + 1` of a read: React Query's default, 1, 2, 4 s */
const relistDelayMs = (failures: number) => Math.min(1000 * 2 ** failures, 30_000)

/** A new draft holds no stored image; a copy says what the server listed, or nothing is known. */
function listingOf(copy: DraftCopy | undefined): ImageListing | null {
  if (!copy) return { images: [], complete: true }
  return copy.images ?? null
}

/** Every upload the draft shows, by where: the cover's, each of the gallery's, the body's once each */
function shownUploads(draft: Draft): ShownUpload[] {
  const shown: ShownUpload[] = []
  if (draft.cover && 'uploadId' in draft.cover) {
    shown.push({ uploadId: draft.cover.uploadId, field: 'cover' })
  }
  for (const ref of draft.media)
    if ('uploadId' in ref) shown.push({ uploadId: ref.uploadId, field: 'media' })
  for (const uploadId of bodyUploadIds(draftBodyNodes(draft.body))) {
    shown.push({ uploadId, field: 'body' })
  }
  return shown
}

/** No upload a leave would lose */
const NO_IMAGE_RISK: ImageLeaveRisk = { uploading: 0, failed: 0 }

/** Nothing shown was in flight or failed */
const NONE_FAILED: SettledImages = { failed: 0, fields: [] }

/** The draft's field a saved field is read from: the same name, but `cover` for the cover. */
function draftFieldOf(name: SavedFieldName): keyof Draft {
  return name === 'coverAssetId' ? 'cover' : name
}

/**
 * Whether a write changed what a saved field is read from. The body by reference: the editor
 * writes a new value. The cover and the gallery by reference: an upload that becomes ready is
 * marked on its own (see `DraftSession.handleImageReady`).
 */
function savedFieldEqual(name: SavedFieldName, a: Draft, b: Draft) {
  switch (name) {
    case 'tags':
      return a.tags.length === b.tags.length && a.tags.every((tag, index) => tag === b.tags[index])
    case 'coverAssetId':
      return sameRef(a.cover, b.cover)
    case 'media':
      return (
        a.media.length === b.media.length &&
        a.media.every((ref, index) => sameRef(ref, b.media[index] ?? null))
      )
    default:
      return a[name] === b[name]
  }
}

function savedFieldsDiffer(a: Draft, b: Draft) {
  return SAVED_FIELDS.some((name) =>
    name === 'body' ? !draftBodiesEqual(a.body, b.body) : !savedFieldEqual(name, a, b),
  )
}

/**
 * The body as the save reads it: the editor's nodes as they are, a string parsed back to nodes,
 * `[]` for the empty string, with its images as a save writes them (`saved-images.ts`).
 * `undefined` for a string that is not JSON, which no editor writes: the body is then left as the
 * server holds it.
 */
function bodyNodes(body: DraftBody, images: SessionImages | null): unknown {
  return savedBodyNodes(draftBodyNodes(body), images)
}

/** The saved fields of a draft other than its body, as a save of this session would write them. */
export function savedFieldsOf(
  draft: Draft,
  images: SessionImages | null,
): Omit<SavedFields, 'body'> {
  return {
    type: draft.type,
    title: draft.title,
    subtitle: draft.subtitle,
    spaceId: draft.spaceId,
    tags: [...draft.tags],
    visibility: draft.visibility,
    rewardsEnabled: draft.rewardsEnabled,
    coverAssetId: savedCoverOf(draft.cover, images),
    media: savedMediaOf(draft.media, images),
  }
}

/**
 * The draft a recovery copy restores, over `base` (the server's copy): each saved field the copy
 * holds, and a field it does not hold keeps the server's value. The image fields come back as
 * stored references (`{ assetId }`), the way `copyFromLoaded` makes them; the session's `stored`
 * stays the server's, and drawing them is the images' (`SessionImages.resolve`: stored, missing or
 * unknown, by the server's listing).
 *
 * An id the listing calls `missing` (gone, or never this draft's) is left out here: a save writes
 * every `{ assetId }` as it is (`saved-images.ts`, which trusts a stored id as the server's own),
 * and an id from a copy is not the server's, so writing it would be refused
 * (`draft-image-not-usable`) and stop the restore's save. A missing cover leaves no cover.
 */
function restoredDraft(
  base: Draft,
  fields: Partial<SavedFieldsWithoutBody>,
  images: Pick<SessionImages, 'resolve'> | null,
): Draft {
  const { coverAssetId, media, ...rest } = fields
  const plain = Object.fromEntries(
    Object.entries(rest).filter(([, value]) => value !== undefined),
  ) as Partial<Draft>
  const kept = (assetId: string) => images?.resolve({ assetId }).phase !== 'missing'
  return {
    ...base,
    ...plain,
    ...(coverAssetId === undefined
      ? {}
      : { cover: coverAssetId !== null && kept(coverAssetId) ? { assetId: coverAssetId } : null }),
    ...(media === undefined ? {} : { media: media.filter(kept).map((assetId) => ({ assetId })) }),
  }
}

/**
 * Whether the page can work on a draft: its stored body was opened. The one decision about it;
 * `useDraftOpenable()` and every save path read it. A draft that is not openable gets no save
 * queue, no save, no leave warning, and no save status.
 */
export function isDraftOpenable(snapshot: Pick<DraftSessionSnapshot, 'bodyIssue'>): boolean {
  return snapshot.bodyIssue === null
}

/** Why `ensureStored` could not store the draft. */
export type NotStoredReason =
  | StopReason
  /** The page cannot open the draft, so nothing saves it */
  | 'not-openable'
  /** Saving is not enabled: on the server, or after the create layout went */
  | 'saving-off'

/** `ensureStored` rejects with it when the draft will not be stored without the author. */
export class DraftNotStoredError extends Error {
  override readonly name = 'DraftNotStoredError'
  readonly reason: NotStoredReason

  constructor(reason: NotStoredReason) {
    super(`The draft is not stored: ${reason}`)
    this.reason = reason
  }
}

function abortError(): DOMException {
  return new DOMException('The wait for the draft to be stored was aborted', 'AbortError')
}

/**
 * Sessions whose create layout went while they still had something unsaved, by draft id, for the
 * next store of the same tab to take over (see `DraftStore.open`). The browser keeps one per tab
 * (`draft-handover.ts`); a test passes its own.
 */
export type DraftHandover = Map<string, HandedOverSession>

/** A session left to the next store, with the call that ends its own retry window. */
export interface HandedOverSession {
  session: DraftSession
  cancel: () => void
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
  /**
   * A session of the new draft minted `id` for its first save, on its first change: the browser
   * records it in the history entry the draft is written on (see `markNewDraftEntry`).
   */
  onMinted?: (session: DraftSession, id: string) => void
  /**
   * The first recovery copy of a new draft was stored, under `id`: the browser can find it there
   * now, so its entry takes the draft's address (#73).
   */
  onFirstCopy?: (session: DraftSession, id: string) => void
}

/** How the author leaves: the tab goes away, or the page navigates out of the create routes. */
export type LeaveKind = 'close' | 'navigate'

/** A confirmed save of any session of the store: see `DraftStore.subscribeSaved`. */
export interface DraftSavedEvent {
  id: string
  revision: number
  /** A first save: the server made the row */
  created: boolean
  /** The saved title and type, as the server now holds them */
  title: string
  type: DraftType
  /** The server's time of the save */
  savedAt: Date
}

/** What `session.flush()` answers: everything saved, with what the server holds, or why not. */
export type SessionFlushResult =
  | {
      ok: true
      /** The stored draft's id; `null` for a new draft with nothing to save */
      id: string | null
      /** The revision the server confirmed; 0 for a new draft with nothing to save */
      revision: number
    }
  | Exclude<FlushResult, { ok: true }>

/** What `DraftStore.pauseSaving` hands back once nothing of the draft is in flight. */
export interface PausedDraft {
  /** Goes on saving as if nothing happened: what was changed meanwhile is saved as usual. */
  resume(): void
  /**
   * The draft is gone (deleted, or published): its queues are dropped, its sessions' uploads are
   * canceled and their previews released, its sessions leave the store and the handover, waiting
   * `ensureStored` calls reject with an `AbortError`, and every `onDrop` listener is called with
   * the id. The tab's revision record keeps the id.
   */
  drop(): void
  /** Whether a saved field was changed since the last confirmed save (the pause keeps it). */
  hasUnsavedChanges(): boolean
}

/** What a session asks of its store. */
interface SessionHost {
  saving(): DraftSaving | null
  created(session: DraftSession, id: string): void
  saved(session: DraftSession, answer: SavedAnswer): void
  /** The session now shows what the server holds at `event.revision`, with no save of its own */
  replaced(event: DraftSavedEvent): void
  /** This tab is publishing the session's draft: nothing of a conflict's choices may write */
  isLocked(session: DraftSession): boolean
  /** Another way out of the conflict was taken: the Keep both copy not stored yet goes */
  abandonKeptCopy(session: DraftSession): void
  /** The recovery copy's writer for a session's queue, or `null` with no copies */
  copyWriter(session: DraftSession, id: string, minted: boolean): DraftCopyWriter | null
}

const NO_HOST: SessionHost = {
  saving: () => null,
  created: () => undefined,
  saved: () => undefined,
  replaced: () => undefined,
  isLocked: () => false,
  abandonKeptCopy: () => undefined,
  copyWriter: () => null,
}

/** The longest publish waits for a published draft's copy to be removed before it leaves. */
export const COPY_REMOVAL_WAIT_MS = 1_000

/** How long a page waits for its read of a draft's recovery copy before it goes on without it. */
export const COPY_READ_BOUND_MS = 1_000

/**
 * Where this page's read of a draft's recovery copy stands. `reading` until it answers or the bound
 * passes; `late` once the bound passed first (the page goes on as with no copy).
 */
export type RecoveryReadState =
  | { kind: 'reading' }
  | { kind: 'late' }
  | { kind: 'read'; read: CopyRead }

/** No bound on the body: the server's copy is compared as it is. */
const NO_BODY_LIMITS = { maxBytes: Number.POSITIVE_INFINITY, maxDepth: Number.POSITIVE_INFINITY }

/** See `DraftStore.takeRecovery`. */
export type RecoveryTaken = 'none' | 'removed' | 'restored'

/**
 * This page load's name in the recovery copies it writes, shared by every store of the load (as the
 * handover is): a copy a session of this load wrote is that session's own (see `takeRecovery`).
 */
const PAGE_WRITER = `w${Math.random().toString(36).slice(2, 10)}`

/** No copy: the read answered none, or there are no copies (the server, a browser without them). */
export const NO_RECOVERY: RecoveryReadState = Object.freeze({
  kind: 'read',
  read: Object.freeze({ kind: 'none' }),
})

/** What a restored session saves from: the copy's base and the request it held (#73). */
interface Restoring {
  copy: RecoveryCopy
  started: boolean
}

/** What a choice in the conflict dialog answers: done, or why not, as a flush answers. */
export type ConflictChoiceResult =
  | { ok: true }
  | Exclude<FlushResult, { ok: true }>
  /** This tab is publishing the draft (`PublishLocks`): the choice wrote nothing */
  | { ok: false; reason: 'publishing' }

/**
 * One draft held in memory: an external store for `useSyncExternalStore`, with the writers the
 * editor uses. A write notifies the scopes reading it.
 */
export class DraftSession {
  private snapshot: DraftSessionSnapshot
  private readonly listeners = new Set<() => void>()
  private mounted = 0
  private everCommitted = false
  private listing: ImageListing | null
  private liveImages: LiveImages | null = null
  private readonly imagesFactory: SessionImagesFactory | undefined

  /**
   * The latest draft, written as soon as it changes, before any render. For handlers that run
   * between a write and the next render.
   */
  readonly draftRef: { current: Draft }

  /** The key the store holds the session under. */
  readonly key: DraftKey

  private host: SessionHost
  private queue: DraftSaveQueue | null = null
  /** The conflict copy last compared with the draft (`settleMatchingConflict`) */
  private comparedConflict: unknown = undefined
  private writer: DraftCopyWriter | null = null
  /** The host whose `copyWriter` made `writer` */
  private writerHost: SessionHost | null = null
  private restoring: Restoring | null = null
  /** `drop` was called: the draft is gone, and no queue is made again */
  private dropped = false
  /** `pauseQueue` was called: a queue made meanwhile starts paused */
  private paused = false
  private unsubscribeQueue: (() => void) | undefined
  /** The first save `ensureStored` waits on, shared by every caller; with its rejecter */
  private storing: {
    promise: Promise<{ id: string; revision: number }>
    abort: () => void
  } | null = null

  /** Saves only when asked (`DraftSaveQueueOptions.manual`): the Keep both copy's session */
  private readonly manual: boolean

  constructor(
    key: DraftKey,
    copy: DraftCopy | undefined,
    host: SessionHost = NO_HOST,
    imagesFactory?: SessionImagesFactory,
    options: { manual?: boolean } = {},
  ) {
    this.key = key
    this.host = host
    this.manual = options.manual ?? false
    this.snapshot = snapshotFrom(key, copy)
    this.draftRef = { current: this.snapshot.draft }
    this.listing = listingOf(copy)
    this.imagesFactory = imagesFactory
  }

  /**
   * The draft's images: every image this session draws or uploads resolves here. One object for
   * the session's life, whose images are built on first use and again after {@link disposeImages},
   * so a surface that kept it never holds disposed ones. `null` when the store was given no factory.
   */
  get images(): LiveImages | null {
    const factory = this.imagesFactory
    if (!factory) return null
    this.liveImages ??= liveImages(() =>
      factory({ session: this, listing: this.listing, onReady: this.handleImageReady }),
    )
    return this.liveImages
  }

  /**
   * An upload became ready: what a save writes for the field that shows it changed, though the
   * draft did not. Only that field is marked: the cover, the gallery, the body, or several when it
   * shows in several. An upload nothing shows any more marks nothing.
   */
  private readonly handleImageReady = (uploadId: string) => {
    const { cover, media, body } = this.draftRef.current
    const fields: SavedFieldName[] = []
    if (cover && 'uploadId' in cover && cover.uploadId === uploadId) fields.push('coverAssetId')
    if (media.some((ref) => 'uploadId' in ref && ref.uploadId === uploadId)) fields.push('media')
    if (bodyUploadIds(draftBodyNodes(body)).has(uploadId)) fields.push('body')
    if (fields.length === 0) return
    const queue = this.ensureQueue()
    if (!queue) return
    for (const field of fields) queue.markChanged(field)
    // What a save writes changed: the copy follows a second later, as after any other change.
    this.writer?.changed()
  }

  /**
   * Waits until no upload the draft shows (the cover, the gallery, the body) is in flight, and
   * answers how many of those it shows cannot be saved: failed, canceled, or from another page.
   * Rejects with an `AbortError` when `signal` aborts: an upload that waits on the network or on a
   * stopped draft does not end by itself. At once with none failed when the session has no images.
   */
  settleImages(signal?: AbortSignal): Promise<SettledImages> {
    const images = this.liveImages
    if (!images) {
      return signal?.aborted ? Promise.reject(abortError()) : Promise.resolve(NONE_FAILED)
    }
    return images.settle(() => shownUploads(this.draftRef.current), signal)
  }

  /**
   * Hands a newer listing of the draft's images to the session: what `resolve` answers for a
   * stored id follows it at once, and images built later start from it. Safe at any time; the
   * store calls it when it loads a newer copy in place (`loadSilently`).
   */
  setImageListing(listing: ImageListing | null) {
    this.listing = listing
    this.liveImages?.setListing(listing)
  }

  /**
   * Reads the draft's images again after a copy with no listing replaced the draft (a conflict's
   * saved copy, #72). Until the answer, the page's own listing stands, marked not complete
   * (`takeCopy`): an image it knew is drawn as before, and one it never knew (added on another
   * device) is `unknown`, "can't be shown right now" with no Remove, never missing. A failed read is
   * tried again, three times, after 1, 2 and 4 s, as the app's reads are (React Query's default).
   * An answer for a draft replaced again meanwhile, or dropped, is not taken.
   */
  async relistImages(read: () => Promise<ImageListing | null>): Promise<void> {
    const epoch = this.snapshot.contentEpoch
    const current = () => !this.dropped && this.snapshot.contentEpoch === epoch
    for (let failures = 0; ; failures += 1) {
      let listing: ImageListing | null
      try {
        listing = await read()
      } catch {
        if (failures >= RELIST_RETRIES) return
        await new Promise((resolve) => setTimeout(resolve, relistDelayMs(failures)))
        if (!current()) return
        continue
      }
      if (listing === null || !current()) return
      this.setImageListing(listing)
      return
    }
  }

  /**
   * Stops every upload of the session and releases its previews: the create layout when it
   * unmounts, and the store when the draft is dropped (deleted or published).
   */
  readonly disposeImages = () => {
    this.liveImages?.end()
  }

  /**
   * The session's save queue, or `null` while it has none: before the first change to a saved
   * field, while saving is not enabled (on the server), and always for a body the editor could not
   * open. Every save path (the autosave, the Save draft button, the flush on leave) goes through
   * here, so a `bodyIssue` session is never saved by any of them.
   */
  get saveQueue(): DraftSaveQueue | null {
    if (!isDraftOpenable(this.snapshot)) return null
    return this.queue
  }

  /**
   * Moves the session to another store's host (see `DraftStore.open` on a handover) and saves
   * through it from now on. Its recovery copy is written by that host's writer too (see
   * `bindWriter`), so a session taken over from the handover goes on writing for this store.
   */
  adoptHost(host: SessionHost) {
    if (this.host === host) return
    this.host = host
    this.bindWriter()
  }

  /**
   * Gives the session's queue a copy writer of its own host, if it has one of another (a session
   * taken over from the handover). The host has none to give before saving is on: the takeover
   * happens in render, and saving comes on in the layout's effect, which calls this again. Until
   * then the old writer goes on (the earlier store's gates), so a change is never left with no
   * writer while `onDevice` says it is copied. The old one hands its state over and goes; the
   * copy it wrote stays.
   */
  bindWriter() {
    if (this.writerHost === this.host) return
    const id = this.snapshot.draftId ?? this.queue?.id ?? null
    if (!this.queue || id === null) return
    const next = this.copyWriterFor(id, false)
    if (!next) return
    this.writer?.handOver(next)
    this.writer = next
    this.writerHost = this.host
  }

  /**
   * Resolves with the draft's id and revision once the server holds it: at once when it has
   * confirmed a revision already; otherwise a first save is sent now, even with nothing in the
   * draft (see `DraftSaveQueue.requestStored`). It waits through retries and offline. It rejects
   * with a `DraftNotStoredError` carrying the reason when the queue stops first, or the draft
   * cannot be saved at all, and with an `AbortError` when `signal` aborts or the queue is dropped.
   * Calls made while one is waiting share its save; a call after a rejection asks again.
   *
   * To follow a draft that is not stored yet, read `getSnapshot()` (`draftId`, `null` until the
   * first save is answered; `save`, the queue's status with its `phase` and stop `reason`, `null`
   * until the session has a queue) and `subscribe`.
   */
  ensureStored(options: { signal?: AbortSignal } = {}): Promise<{ id: string; revision: number }> {
    const { signal } = options
    if (signal?.aborted) return Promise.reject(abortError())
    // Before the stored check: an image added to a draft that is never saved would be lost.
    if (!isDraftOpenable(this.snapshot)) {
      return Promise.reject(new DraftNotStoredError('not-openable'))
    }
    const { draftId, revision } = this.snapshot
    if (draftId !== null && revision >= 1) return Promise.resolve({ id: draftId, revision })

    // `startStoring` may settle at once (a stop known now): it then holds nothing, and the next call
    // asks again.
    const shared = (this.storing ?? this.startStoring()).promise
    if (!signal) return shared
    return new Promise((resolve, reject) => {
      const handleAbort = () => {
        reject(abortError())
      }
      signal.addEventListener('abort', handleAbort, { once: true })
      shared.then(
        (stored) => {
          signal.removeEventListener('abort', handleAbort)
          resolve(stored)
        },
        (error: unknown) => {
          signal.removeEventListener('abort', handleAbort)
          reject(error instanceof Error ? error : new Error(String(error)))
        },
      )
    })
  }

  private startStoring(): NonNullable<DraftSession['storing']> {
    const settle: {
      resolve: (stored: { id: string; revision: number }) => void
      reject: (error: Error) => void
    } = { resolve: () => undefined, reject: () => undefined }
    const promise = new Promise<{ id: string; revision: number }>((resolve, reject) => {
      settle.resolve = resolve
      settle.reject = reject
    })
    // Callers that do not wait (none should) must not see an unhandled rejection.
    promise.catch(() => undefined)

    let unsubscribe: () => void = () => undefined
    const finish = (outcome: { stored: { id: string; revision: number } } | { error: Error }) => {
      unsubscribe()
      if (this.storing === storing) this.storing = null
      if ('stored' in outcome) settle.resolve(outcome.stored)
      else settle.reject(outcome.error)
    }
    const check = () => {
      const { draftId, revision, save } = this.snapshot
      if (draftId !== null && revision >= 1) {
        finish({ stored: { id: draftId, revision } })
        return true
      }
      if (save?.phase === 'stopped' && save.reason) {
        finish({ error: new DraftNotStoredError(save.reason) })
        return true
      }
      return false
    }

    const storing = { promise, abort: () => finish({ error: abortError() }) }
    this.storing = storing
    const queue = this.ensureQueue()
    if (!queue) {
      finish({ error: new DraftNotStoredError('saving-off') })
      return storing
    }
    unsubscribe = this.subscribe(() => {
      check()
    })
    queue.requestStored()
    this.handleQueueStatus()
    check()
    return storing
  }

  /**
   * Whether leaving now would lose a saved field's change: `close` when the tab goes away (see
   * `DraftSaveQueue.leaveRisk`), `navigate` when the author leaves the create routes and the page
   * stays (see `DraftSaveQueue.sendBlocked`). Never for a draft that is not openable: nothing of it
   * is saved, so nothing is at risk.
   */
  leaveRisk(kind: LeaveKind): boolean {
    const queue = this.saveQueue
    if (!queue) return false
    return kind === 'close' ? queue.leaveRisk() : queue.sendBlocked()
  }

  /**
   * The uploads the draft shows that leaving would lose: on their way (they would be canceled), or
   * failed and still shown. Read without building images.
   */
  imageLeaveRisk(): ImageLeaveRisk {
    return this.liveImages?.leaveRisk(shownUploads(this.draftRef.current)) ?? NO_IMAGE_RISK
  }

  /** What the draft's shown uploads are doing now (`LiveImages.uploadState`); `null` with no images */
  uploadState(): UploadState | null {
    return this.liveImages?.uploadState(shownUploads(this.draftRef.current)) ?? null
  }

  /** The bytes a leave would send for this session; 0 when nothing would be. */
  pendingBytes(): number {
    return this.saveQueue?.pendingBytes() ?? 0
  }

  /** Sends what is unsaved now, if anything, and reports how that went. */
  /**
   * Sends what is unsaved now, if anything, and reports how that went: everything saved answers the
   * id and the revision the server holds (for publish to publish at), a stop answers its reason.
   */
  async flush(options: { timeoutMs?: number } = {}): Promise<SessionFlushResult> {
    const queue = this.saveQueue
    const result = queue ? await queue.flush(options) : ({ ok: true } as const)
    if (!result.ok) return result
    const { draftId, revision } = this.snapshot
    return { ok: true, id: draftId, revision }
  }

  /** Stops the queue sending (see `DraftSaveQueue.pause`); a queue made later starts paused. */
  pauseQueue() {
    this.paused = true
    this.queue?.pause()
  }

  /** Undoes `pauseQueue`. */
  resumeQueue() {
    this.paused = false
    this.queue?.resume()
  }

  /** Resolves once no request of this session is in flight. */
  whenIdle(): Promise<void> {
    return this.queue?.whenIdle() ?? Promise.resolve()
  }

  /**
   * The draft is gone (deleted or published): its queue is dropped, its uploads end, and nothing
   * of it saves again, not even an upload that was answered meanwhile.
   */
  drop() {
    this.dropped = true
    this.disposeQueue()
    this.disposeImages()
  }

  /** Drops the queue for good: see `DraftSaveQueue.dispose`. The next change makes a new one. */
  disposeQueue() {
    this.storing?.abort()
    this.unsubscribeQueue?.()
    this.unsubscribeQueue = undefined
    this.queue?.dispose()
    this.queue = null
    this.writer?.dispose()
    this.writer = null
    this.writerHost = null
    // No writer for the next change until a new queue makes one.
    this.setOnDevice(false)
  }

  /** The saved fields and the body as a save reads them. */
  readSaved(): { fields: Omit<SavedFields, 'body'>; body: unknown } {
    const draft = this.draftRef.current
    return {
      fields: savedFieldsOf(draft, this.liveImages),
      body: bodyNodes(draft.body, this.liveImages),
    }
  }

  /**
   * Removes the draft's recovery copy whatever it holds, through its writer and the gate, and
   * turns `onDevice` off; the next change writes a copy again. For #72's "use the saved version":
   * the session takes the server's text, and `removeIfHolds` would leave a copy of the discarded
   * words for the next load to restore. A session with no queue has no writer, and no copy of its
   * own to discard.
   */
  discardRecoveryCopy() {
    this.writer?.discard()
    this.setOnDevice(false)
  }

  /** Writes the recovery copy now, if one is due: the page is being hidden. */
  writeCopyNow() {
    this.writer?.writeNow()
  }

  /**
   * See `DraftSessionSnapshot.awaitingRecovery`. Set in render, without notifying (the first render
   * of the draft's scope); cleared once the read answers or the bound passes, notifying.
   */
  markAwaitingRecovery() {
    if (this.snapshot.awaitingRecovery || this.hasUnsavedChanges) return
    this.snapshot = { ...this.snapshot, awaitingRecovery: true }
  }

  endAwaitingRecovery() {
    if (this.snapshot.awaitingRecovery) this.set({ awaitingRecovery: false })
  }

  /** See `DraftSessionSnapshot.onDevice`; only the copy's writer sets it. */
  setOnDevice(onDevice: boolean) {
    if (this.snapshot.onDevice !== onDevice) this.set({ onDevice })
  }

  /**
   * Puts the recovery copy's text in the session, in place and without notifying, before any scope
   * draws it (in render, like `loadSilently`; a scope drawn before draws a new `DraftScope`, keyed by
   * the restore): `draft` is the copy's text over the server's copy,
   * which stays what the server holds (`savedDraft`). The revision is the copy's base: its save
   * meets the server's revision check (see `startRestore`). Only for a session with no queue (nothing
   * of its own changed); once per copy.
   */
  prepareRestore(copy: RecoveryCopy, draft: Draft) {
    if (this.restoring?.copy === copy) return
    if (this.queue) return
    this.restoring = { copy, started: false }
    this.snapshot = { ...this.snapshot, draft, revision: copy.baseRevision }
    this.draftRef.current = draft
  }

  /**
   * Saves the restored text now (in an effect): the queue is made on the copy's base with the
   * request the copy held to send again first, every saved field is marked changed, and the queue
   * flushes. The server's answer settles it: saved, a repeat of the earlier page's own save
   * (`saved`), or a conflict.
   */
  startRestore() {
    const restoring = this.restoring
    if (!restoring || restoring.started) return
    const queue = this.ensureQueue()
    if (!queue) return
    restoring.started = true
    for (const name of SAVED_FIELDS) queue.markChanged(name)
    this.writer?.changed()
    void queue.flush()
  }

  /** Whether the session holds a restored copy (see `prepareRestore`). */
  get restored(): RecoveryCopy | null {
    return this.restoring?.copy ?? null
  }

  /**
   * The recovery copy writer (#73) for this session's queue, from its host. The Keep both copy's
   * session (a manual queue) has none, in `ensureQueue` and `bindWriter` alike: it holds the
   * server's text, sent by its one press, and a copy of it would be restored as a draft that may
   * never exist.
   */
  private copyWriterFor(id: string, minted: boolean): DraftCopyWriter | null {
    return this.manual ? null : this.host.copyWriter(this, id, minted)
  }

  private ensureQueue(): DraftSaveQueue | null {
    if (this.dropped || !isDraftOpenable(this.snapshot)) return null
    if (this.queue) return this.queue
    const saving = this.host.saving()
    if (!saving) return null

    const { draftId, revision, savedDraft } = this.snapshot
    const resend = this.restoring?.copy.pending ?? undefined
    const confirmedFrom = revision > 0 && savedDraft ? savedDraft : null
    // The loaded copy, in the form a save compares: what the server sent, read back through the
    // same projection as every save.
    const confirmedBody = confirmedFrom
      ? toSavedBody(bodyNodes(confirmedFrom.body, this.liveImages), saving.limits.bodyLimits)
      : null
    const confirmed: SavedFields = confirmedFrom
      ? {
          ...savedFieldsOf(confirmedFrom, this.liveImages),
          body: confirmedBody?.kind === 'body' ? confirmedBody.value : [],
        }
      : { ...NEW_DRAFT_FIELDS, tags: [], media: [] }

    // A new draft's id is minted here, once; the session takes it when the server confirms it.
    const id = draftId ?? saving.newDraftId()
    const queue = new DraftSaveQueue({
      draftId: id,
      revision,
      confirmed,
      // Every save reads the draft through the images' projection (`saved-images.ts`): an upload
      // is written once ready, as its asset, and never before.
      read: () => {
        const draft = this.draftRef.current
        return {
          fields: savedFieldsOf(draft, this.liveImages),
          body: bodyNodes(draft.body, this.liveImages),
        }
      },
      transport: saving.transport,
      env: saving.env,
      ...saving.limits,
      record: saving.record,
      onSaved: this.handleSaved,
      manual: this.manual,
      ...(resend ? { resend } : {}),
    })
    if (this.paused) queue.pause()
    this.queue = queue
    this.unsubscribeQueue = queue.subscribe(this.handleQueueStatus)
    this.writer = this.copyWriterFor(id, draftId === null)
    this.writerHost = this.writer ? this.host : null
    if (draftId === null) saving.onMinted?.(this, id)
    return queue
  }

  private readonly handleSaved = (answer: SavedAnswer) => {
    const wasNew = this.snapshot.draftId === null
    this.set({ draftId: answer.id, revision: answer.revision })
    if (wasNew) this.host.created(this, answer.id)
    this.host.saved(this, answer)
  }

  private readonly handleQueueStatus = () => {
    const queue = this.queue
    if (!queue) return
    const save = queue.getStatus()
    if (this.settleMatchingConflict(queue, save)) return
    // Settled: what the editor holds is what the server holds, for every saved field.
    this.set(save.unsaved ? { save } : { save, savedDraft: snapshotDraft(this.draftRef.current) })
    if (!save.unsaved && this.restoring?.started) this.restoring = null
    this.writer?.statusChanged()
  }

  /**
   * A conflict whose saved copy holds exactly what this draft holds (two tabs made the same change,
   * or a recovered copy that had landed) has nothing to choose between: the queue is rebased on the
   * copy at once, the record reset, and no dialog shows. Answers whether it did that.
   */
  private settleMatchingConflict(queue: DraftSaveQueue, save: DraftSaveStatus): boolean {
    if (save.phase !== 'stopped' || save.reason !== 'conflict') return false
    if (save.conflict === this.comparedConflict) return false
    this.comparedConflict = save.conflict
    const copy = readSavedCopy(save.conflict)
    const saving = this.host.saving()
    if (!copy || !saving) return false
    const draft = this.draftRef.current
    const limits = saving.limits.bodyLimits
    const images = this.liveImages
    if (!copyMatches(savedFieldsOf(draft, images), bodyNodes(draft.body, images), copy, limits)) {
      return false
    }
    this.rebaseNow(queue, copy, saving)
    // Nothing differs: the flush finds nothing to send, and marks the draft saved.
    void queue.flush()
    return true
  }

  /** Makes `copy` what the queue builds on; the next save sends what differs, on its revision. */
  private rebaseNow(queue: DraftSaveQueue, copy: SavedCopy, saving: DraftSaving) {
    queue.rebase({
      revision: copy.revision,
      confirmed: confirmedOfCopy(copy, saving.limits.bodyLimits),
    })
    saving.record?.reset(copy.id, copy.revision)
    this.set({ revision: copy.revision })
  }

  /**
   * "Keep this version" (#72): the saved copy becomes what the queue builds on, and what this draft
   * holds is saved over it, as an ordinary save: only what differs, on the copy's revision. Waits
   * for a request in flight first. Answers as the flush does: a second conflict stops the queue
   * again, with the newer copy.
   */
  async keepThisVersion(copy: SavedCopy): Promise<ConflictChoiceResult> {
    if (this.host.isLocked(this)) return { ok: false, reason: 'publishing' }
    this.host.abandonKeptCopy(this)
    const queue = this.saveQueue
    const saving = this.host.saving()
    if (!queue || !saving) return { ok: false, reason: 'disposed' }
    await queue.whenIdle()
    if (this.queue !== queue) return { ok: false, reason: 'disposed' }
    // Once rebased (a first try that failed) or saved past the copy, this is a plain flush: a
    // second rebase would take back what the server confirmed since.
    if (queue.revision < copy.revision) this.rebaseNow(queue, copy, saving)
    const result = await queue.flush()
    return result.ok ? { ok: true } : result
  }

  /**
   * "Use the saved copy" (#72): the session's draft becomes `copy`, as a fresh load of it would be
   * (a body this editor cannot open gives the unreadable notice, and nothing saves over it). The
   * queue goes, as for `loadSilently`; the next change makes one based on the copy. Nothing is
   * sent. The tab's record and the drafts lists learn the copy's revision.
   */
  async replaceWithCopy(copy: DraftCopy, savedAt: Date): Promise<ConflictChoiceResult> {
    if (this.host.isLocked(this)) return { ok: false, reason: 'publishing' }
    await this.whenIdle()
    if (this.host.isLocked(this)) return { ok: false, reason: 'publishing' }
    const { draftId } = this.snapshot
    // This device's pictures the copy replaces: an upload on its way is canceled, so it never
    // lands in the draft later; a ready one is simply no longer named.
    const shown = shownUploads(this.draftRef.current)
    // The recovery copy (#73) holds this device's text, just discarded: left there, the next load
    // would restore it over the saved copy and stop on this conflict again. Removed before the
    // copy is taken, while the session still has its writer (`takeCopy` disposes it).
    this.discardRecoveryCopy()
    this.takeCopy(copy)
    for (const { uploadId } of shown) this.liveImages?.cancel(uploadId)
    for (const listener of this.listeners) listener()
    if (draftId === null) return { ok: true }
    this.host.saving()?.record?.reset(draftId, copy.revision)
    this.host.replaced({
      id: draftId,
      revision: copy.revision,
      created: false,
      title: copy.draft.title,
      type: copy.draft.type,
      savedAt,
    })
    return { ok: true }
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
   * queue answers while it exists, from what a save would write.
   */
  get hasUnsavedChanges() {
    if (!isDraftOpenable(this.snapshot)) return false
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
    if (this.snapshot.awaitingRecovery) return
    const previous = this.draftRef.current
    const next = { ...previous, ...partial }
    this.draftRef.current = next
    this.set({ draft: next })

    const changed = SAVED_FIELDS.filter(
      (name) => draftFieldOf(name) in partial && !savedFieldEqual(name, previous, next),
    )
    if (changed.length === 0) return
    const queue = this.ensureQueue()
    if (!queue) return
    for (const name of changed) queue.markChanged(name)
    this.writer?.changed()
  }

  /** The editor's value on a change of the text, by reference; or a body string. */
  readonly setContent = (body: DraftBody) => {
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
    this.takeCopy(copy)
  }

  /** The one way a session's draft is replaced by a copy: `contentEpoch` is raised. Notifies no one. */
  private takeCopy(copy: DraftCopy) {
    // Use the saved copy, or a newer load: a Keep both copy pending for the old one goes.
    this.host.abandonKeptCopy(this)
    this.storing?.abort()
    this.unsubscribeQueue?.()
    this.unsubscribeQueue = undefined
    this.queue?.dispose()
    this.queue = null
    this.comparedConflict = undefined
    this.writer?.dispose()
    this.writer = null
    // No longer a restored session (#73): the next queue sends no request of the earlier page, and
    // `restored` answers null. The store's `takeRecovery` answer for the id stays `restored` for
    // the page load; with this cleared it only draws the session, and `startRestore` does nothing.
    this.restoring = null
    const contentEpoch = this.snapshot.contentEpoch + 1
    this.snapshot = { ...snapshotFrom(this.snapshot.draftId, copy), contentEpoch }
    this.draftRef.current = this.snapshot.draft
    // A copy with no listing of its own (a conflict's saved copy) keeps what this page knows: a
    // draft's ready image is never removed while the draft exists. Only its completeness is not
    // trusted, so an image of the copy the page never listed is unknown, not missing.
    const known = this.listing
    this.setImageListing(
      listingOf(copy) ?? (known === null ? null : { images: known.images, complete: false }),
    )
  }

  private set(partial: Partial<DraftSessionSnapshot>) {
    this.snapshot = { ...this.snapshot, ...partial }
    for (const listener of this.listeners) listener()
  }
}

/**
 * Stores `session` (its first save), answering as a flush does: once it is stored, or at once when
 * the save failed, went offline or was refused. A failed save is left to the queue, which retries
 * the same request; calling this again sends that request now.
 */
async function storeOrReport(
  session: DraftSession,
  timeoutMs: number,
): Promise<ConflictChoiceResult> {
  // Makes the queue and asks for the first save; the flush below reports how it went.
  session.ensureStored().catch(() => undefined)
  const result = await session.flush({ timeoutMs })
  if (!result.ok) return result
  return result.revision >= 1 ? { ok: true } : { ok: false, reason: 'disposed' }
}

/**
 * Every draft session of one create layout, by draft key. Read in render (a lazy `useState`
 * initialiser): `open` creates or returns a session and notifies no one.
 */
export class DraftStore {
  private readonly sessions = new Map<DraftKey, DraftSession>()
  private readonly handover: DraftHandover
  /** The signed-in account's recovery copies (#73), in the browser; `null` without them */
  readonly copies: DraftCopies | null
  private readonly recoveryReads = new Map<string, RecoveryReadState>()
  private readonly copyRemovals = new Map<string, Promise<void>>()
  private readonly recoveryTaken = new Map<string, { copy: RecoveryCopy; outcome: RecoveryTaken }>()
  private readonly recoveryReadListeners = new Set<() => void>()
  private readonly gates = new Map<string, CopyGate>()
  private readonly gateListeners = new Map<string, Set<() => void>>()
  private readonly imagesFactory: SessionImagesFactory | undefined

  /**
   * `handover` holds the sessions an earlier store of this tab left with something unsaved (see
   * `disableSaving`); `open` and `get` take one over. Without it, the store has its own, empty.
   * `copies` are the account's recovery copies; without them none is read or written. `images`
   * builds each session's images (see {@link SessionImagesFactory}); without it no session has
   * images.
   */
  /**
   * `isLocked` tells whether this tab is publishing a session's draft (`PublishLocks.isLocked`):
   * the conflict's choices write nothing while it is.
   */
  constructor(
    options: {
      handover?: DraftHandover
      copies?: DraftCopies | null
      images?: SessionImagesFactory
      isLocked?: (session: DraftSession) => boolean
    } = {},
  ) {
    this.handover = options.handover ?? new Map<string, HandedOverSession>()
    this.copies = options.copies ?? null
    this.imagesFactory = options.images
    this.isLocked = options.isLocked ?? (() => false)
  }

  private readonly isLocked: (session: DraftSession) => boolean

  /**
   * Starts this page's read of the recovery copy of `id`, once (later calls do nothing), and the
   * bound on it. Safe in render: it notifies no one now. Without copies there is nothing to read.
   */
  readRecovery(id: string) {
    const copies = this.copies
    if (!copies || this.recoveryReads.has(id)) return
    // A draft whose id this page minted has its gate open already: no copy of it was read.
    if (this.gates.get(id) === 'free') return
    this.recoveryReads.set(id, { kind: 'reading' })
    this.gates.set(id, 'unread')
    this.sessions.get(id)?.markAwaitingRecovery()
    const endAwaiting = () => {
      for (const session of this.sessionsOf(id)) session.endAwaitingRecovery()
    }
    const bound = setTimeout(() => {
      if (this.recoveryReads.get(id)?.kind !== 'reading') return
      this.recoveryReads.set(id, { kind: 'late' })
      this.notifyRecoveryReads()
      endAwaiting()
    }, COPY_READ_BOUND_MS)
    void copies.read(id).then((read) => {
      clearTimeout(bound)
      endAwaiting()
      const late = this.recoveryReads.get(id)?.kind === 'late'
      if (!late) {
        this.recoveryReads.set(id, { kind: 'read', read })
        this.notifyRecoveryReads()
      }
      // A copy found after the bound, or one a newer page wrote, is left for the next load. One
      // found in time waits for `takeRecovery`, which opens the gate or keeps it shut.
      if (read.kind === 'copy' && !late) return
      const untouched = read.kind === 'unknown-version' || read.kind === 'copy'
      this.setGate(id, untouched ? 'blocked' : 'free')
    })
  }

  /** Where this page's read of the copy of `id` stands; as none without copies. */
  readonly recoveryReadOf = (id: string): RecoveryReadState =>
    this.recoveryReads.get(id) ?? NO_RECOVERY

  /** For `useSyncExternalStore`: called when any read of a copy changes. */
  readonly subscribeRecoveryReads = (listener: () => void) => {
    this.recoveryReadListeners.add(listener)
    return () => {
      this.recoveryReadListeners.delete(listener)
    }
  }

  private notifyRecoveryReads() {
    for (const listener of [...this.recoveryReadListeners]) listener()
  }

  /** See `CopyGates`: whether this page may write or remove the copy of an id. */
  private readonly copyGates: CopyGates = {
    get: (id) => this.gates.get(id) ?? 'unread',
    subscribe: (id, listener) => {
      const listeners = this.gateListeners.get(id) ?? new Set<() => void>()
      listeners.add(listener)
      this.gateListeners.set(id, listeners)
      return () => {
        listeners.delete(listener)
      }
    },
  }

  private setGate(id: string, gate: CopyGate) {
    if (this.gates.get(id) === gate) return
    this.gates.set(id, gate)
    for (const listener of [...(this.gateListeners.get(id) ?? [])]) listener()
  }

  /** The gate of `id`, for tests and the scope. */
  recoveryGateOf(id: string): CopyGate {
    return this.copyGates.get(id)
  }

  /**
   * A session an earlier store left unsaved for `key`, taken over: it is held here with its queue,
   * and it saves through this store. Its draft is what the author last typed, so it wins over any
   * copy (the rule for a session with unsaved changes), and its queue stays the one queue of the
   * draft in this tab: its pending save and the author's next edits go one after the other, on the
   * revisions it confirms.
   *
   * This runs in render (`open`, `get`), so it changes nothing outside this store: the old store's
   * retry window keeps running, and the session stays in the handover, until a scope of this store
   * commits it (`claim`). A render React drops leaves the session to the old window, which disposes
   * it as before: nothing is orphaned.
   */
  private takeOver(key: DraftKey): DraftSession | undefined {
    if (key === null) return undefined
    const left = this.handover.get(key)
    if (!left) return undefined
    left.session.adoptHost(this.host)
    this.sessions.set(key, left.session)
    return left.session
  }

  /**
   * A scope of this store committed `session` (its effect): a session taken over from the
   * handover is this store's from now on. The old retry window is cancelled and the entry removed.
   */
  claim(session: DraftSession) {
    const id = session.getSnapshot().draftId ?? session.saveQueue?.id ?? null
    if (id === null) return
    const left = this.handover.get(id)
    if (left?.session !== session) return
    this.handover.delete(id)
    left.cancel()
    session.adoptHost(this.host)
    if (!this.sessions.has(id)) this.sessions.set(id, session)
  }
  private saving: DraftSaving | null = null
  private newDraftGeneration = 0
  private readonly newDraftListeners = new Set<() => void>()

  private readonly savedListeners = new Set<(event: DraftSavedEvent) => void>()
  private readonly dropListeners = new Set<(id: string) => void>()

  private readonly host: SessionHost = {
    saving: () => this.saving,
    created: (session, id) => {
      // The session is now also the draft at its id: `/create/<id>` and its publish step open it.
      if (!this.sessions.has(id)) this.sessions.set(id, session)
      this.saving?.onCreated?.(session, id)
    },
    saved: (_session, answer) => {
      this.announceSaved({
        id: answer.id,
        revision: answer.revision,
        created: answer.created,
        title: answer.confirmed.title,
        type: answer.confirmed.type,
        savedAt: answer.savedAt,
      })
    },
    replaced: (event) => {
      this.announceSaved(event)
    },
    isLocked: (session) => this.isLocked(session),
    abandonKeptCopy: (session) => {
      this.abandonKeptCopy(session)
    },
    copyWriter: (session, id, minted) => {
      const copies = this.copies
      const saving = this.saving
      if (!copies || !saving) return null
      // A draft whose id this page minted has no copy anywhere yet: nothing to read first.
      if (minted) this.setGate(id, 'free')
      return new DraftCopyWriter({
        copies,
        gates: this.copyGates,
        bodyLimits: saving.limits.bodyLimits,
        writer: PAGE_WRITER,
        source: {
          id,
          read: () => session.readSaved(),
          revision: () => session.saveQueue?.revision ?? session.getSnapshot().revision,
          status: () =>
            session.saveQueue?.getStatus() ?? {
              phase: 'new',
              revision: session.getSnapshot().revision,
              unsaved: false,
            },
          pending: () => session.saveQueue?.pendingRequest ?? null,
          setOnDevice: (onDevice) => {
            session.setOnDevice(onDevice)
          },
          held: () => this.holdsSession(session),
        },
        onFirstWrite: () => {
          if (session.getSnapshot().draftId === null) this.saving?.onFirstCopy?.(session, id)
        },
      })
    },
  }

  private holdsSession(session: DraftSession): boolean {
    for (const held of this.sessions.values()) if (held === session) return true
    return false
  }

  /** Writes every session's recovery copy that is due, now: the page is being hidden. */
  writeCopiesNow() {
    for (const session of this.uniqueSessions()) session.writeCopyNow()
  }

  /**
   * What this page does with the recovery copy its read of `id` found, decided once by the first
   * scope that asks (in render: it notifies no one; every later call answers the same). `source`
   * is the server's copy, `undefined` when the server holds no row under `id`.
   *
   * - `none`: no copy to use. Also for a session that holds changes of its own (it wins and is
   *   drawn as it is): the copy is then left untouched.
   * - `removed`: the copy holds what the server holds, or is of a draft the server no longer holds
   *   (it had been stored: deleted elsewhere). The server's copy loads.
   * - `restored`: the session holds the copy's text over the server's, on the copy's base revision,
   *   and saves it once saving is on (`DraftSession.startRestore`).
   */
  takeRecovery(id: string, source: DraftCopySource | undefined): RecoveryTaken {
    const state = this.recoveryReadOf(id)
    if (state.kind !== 'read' || state.read.kind !== 'copy') return 'none'
    const { copy } = state.read
    const decided = this.recoveryTaken.get(id)
    if (decided?.copy === copy) return decided.outcome
    const outcome = this.decideRecovery(id, source, copy)
    this.recoveryTaken.set(id, { copy, outcome })
    return outcome
  }

  private decideRecovery(
    id: string,
    source: DraftCopySource | undefined,
    copy: RecoveryCopy,
  ): RecoveryTaken {
    const session = this.open(id, source)
    if (session.hasUnsavedChanges) {
      // The session wins. A copy this page load wrote (a session taken over from the handover) is
      // its own, superseded by it: the gate opens and it goes on writing. Another page's copy is
      // left as it is.
      this.setGate(id, copy.writer === PAGE_WRITER ? 'free' : 'blocked')
      return 'none'
    }
    const server = session.readSaved()
    const serverBody = toSavedBody(server.body ?? [], NO_BODY_LIMITS)
    const same =
      source !== undefined &&
      serverBody.kind === 'body' &&
      copyHolds(copy, { fields: server.fields, bodyJson: serverBody.json })
    if (same || (source === undefined && copy.baseRevision > 0)) {
      void this.copies?.remove(id).then(() => {
        this.setGate(id, 'free')
      })
      return 'removed'
    }
    const base = session.getSnapshot().draft
    const draft = restoredDraft(base, copy.fields, session.images)
    session.prepareRestore(copy, { ...draft, body: copy.bodyJson })
    this.setGate(id, 'free')
    return 'restored'
  }

  private announceSaved(event: DraftSavedEvent) {
    for (const listener of [...this.savedListeners]) listener(event)
  }

  /**
   * The copies "Keep both" has not stored yet, by the session whose conflict they answer. None is
   * in `sessions`, so no flush of the store (`flushAll`, `disableSaving`), no leave check and no
   * handover reaches one, and its queue is manual: only a press sends.
   */
  private readonly keptCopies = new Map<DraftSession, { revision: number; copy: DraftSession }>()

  /** The copy Keep both made for a session's conflict, by the saved copy's revision: one only */
  private readonly madeCopies = new WeakMap<DraftSession, { revision: number; copyId: string }>()

  /** The Keep both copy's session pending for `session`'s conflict, if there is one */
  keptCopyOf(session: DraftSession): DraftSession | null {
    return this.keptCopies.get(session)?.copy ?? null
  }

  /**
   * Drops the Keep both copy pending for `session`, if there is one: its queue is disposed, so
   * nothing of it is sent again. A first save of it already sent may still land (and the copy then
   * shows in the draft lists): its answer is not waited for.
   */
  abandonKeptCopy(session: DraftSession) {
    const kept = this.keptCopies.get(session)
    if (!kept) return
    kept.copy.disposeQueue()
    this.keptCopies.delete(session)
  }

  /**
   * "Keep both" (#72): this draft keeps what this device holds, and the saved copy becomes a new
   * draft. Step 1 is one first save of `fields` at a new id, through a session no scope shows and
   * the store does not hold, with a manual queue: it is sent at the press and never again but by a
   * press. A failed, offline or unanswered step 1 answers so; the next press sends the same request
   * (the same save id). A refusal drops the copy: the next press is a new draft. Another choice, a
   * newer copy (a call with another revision) or the session leaving the store abandons it
   * (`abandonKeptCopy`). Once step 1 is saved, step 2 is `keepThisVersion`, started and not waited
   * for: this draft's ordinary queue saves it, with its ordinary states and retries.
   */
  async keepBoth(
    session: DraftSession,
    copy: SavedCopy,
    fields: KeptCopyFields,
    options: { timeoutMs?: number } = {},
  ): Promise<ConflictChoiceResult & { copyId?: string }> {
    const saving = this.saving
    if (!saving) return { ok: false, reason: 'disposed' }
    if (this.isLocked(session)) return { ok: false, reason: 'publishing' }
    // This conflict's copy is made already: a second call creates nothing.
    const made = this.madeCopies.get(session)
    if (made?.revision === copy.revision) return { ok: true, copyId: made.copyId }

    let kept = this.keptCopies.get(session)
    if (kept && kept.revision !== copy.revision) {
      this.abandonKeptCopy(session)
      kept = undefined
    }
    if (!kept) {
      const id = saving.newDraftId()
      // No picture of the saved copy goes with it: no cover, no gallery, and a body without its
      // image nodes (`keepBothOffer`). The server refuses a draft naming another draft's asset.
      const draft: Draft = {
        ...initialDraft,
        type: fields.type,
        title: fields.title,
        subtitle: fields.subtitle,
        body: fields.body,
        spaceId: fields.spaceId,
        tags: [...fields.tags],
        visibility: fields.visibility,
        rewardsEnabled: fields.rewardsEnabled,
        cover: null,
        media: [],
      }
      // No images of its own either: nothing of it uploads, and nothing resolves against a listing.
      const copySession = new DraftSession(
        id,
        { draft, revision: 0, stored: NO_STORED_ASSETS, bodyIssue: null, images: null },
        this.host,
        undefined,
        { manual: true },
      )
      kept = { revision: copy.revision, copy: copySession }
      this.keptCopies.set(session, kept)
    }

    const copyId = kept.copy.key ?? undefined
    const first = await storeOrReport(kept.copy, options.timeoutMs ?? REQUEST_TIMEOUT_MS)
    // A call made meanwhile shared this one's save, and the first to be answered took it in.
    const madeMeanwhile = this.madeCopies.get(session)
    if (madeMeanwhile?.revision === copy.revision) {
      return { ok: true, copyId: madeMeanwhile.copyId }
    }
    // Abandoned while it was sent: the author is past this conflict, so nothing more of it.
    if (this.keptCopies.get(session) !== kept) return { ok: false, reason: 'disposed' }
    if (!first.ok) {
      // Refused: nothing was applied, so the next press starts again with a new draft.
      if (first.reason === 'stopped') this.abandonKeptCopy(session)
      return first
    }
    this.keptCopies.delete(session)
    kept.copy.disposeQueue()
    if (copyId !== undefined) this.madeCopies.set(session, { revision: copy.revision, copyId })

    void session.keepThisVersion(copy)
    return { ok: true, copyId }
  }

  /**
   * Calls `listener` after every confirmed save of any session of this store, synchronously, as the
   * answer is taken in: `created` on a first save. Returns the unsubscribe.
   */
  subscribeSaved(listener: (event: DraftSavedEvent) => void): () => void {
    this.savedListeners.add(listener)
    return () => {
      this.savedListeners.delete(listener)
    }
  }

  /**
   * Calls `listener` with the id when a paused draft is dropped (`PausedDraft.drop`): the uploads
   * of the draft (#76) and its recovery copy (#73) go with it. Returns the unsubscribe.
   */
  onDrop(listener: (id: string) => void): () => void {
    this.dropListeners.add(listener)
    return () => {
      this.dropListeners.delete(listener)
    }
  }

  /** Every session held for `id`: under it, the new draft's if it took that id, a handed-over one. */
  private sessionsOf(id: string): DraftSession[] {
    const found = new Set<DraftSession>()
    for (const session of this.sessions.values()) {
      // Its id, or the one minted for its first save while that is not answered yet.
      if (session.getSnapshot().draftId === id || session.saveQueue?.id === id) found.add(session)
    }
    const held = this.sessions.get(id)
    if (held) found.add(held)
    const left = this.handover.get(id)
    if (left) found.add(left.session)
    return [...found]
  }

  /**
   * Stops sending saves of the draft `id`, for a caller about to delete or publish it: every
   * session held for it is paused. Resolves once none of them has a request in flight, at most
   * `REQUEST_TIMEOUT_MS` later (a request is answered or timed out by then), and at once when
   * nothing is held; it never rejects. While paused, edits still make the draft unsaved.
   *
   * The wait matters for a delete: a first save is an insert that does nothing on a conflict, and a
   * deleted id is free again, so a first save answered after the delete would bring the draft back.
   */
  async pauseSaving(id: string): Promise<PausedDraft> {
    const sessions = this.sessionsOf(id)
    for (const session of sessions) session.pauseQueue()

    if (sessions.length > 0) {
      let bound: ReturnType<typeof setTimeout> | undefined
      await Promise.race([
        Promise.all(sessions.map((session) => session.whenIdle())),
        new Promise<void>((resolve) => {
          bound = setTimeout(resolve, REQUEST_TIMEOUT_MS)
        }),
      ])
      clearTimeout(bound)
    }

    let done = false
    return {
      resume: () => {
        if (done) return
        done = true
        for (const session of sessions) session.resumeQueue()
      },
      drop: () => {
        if (done) return
        done = true
        for (const session of sessions) this.dropSession(session)
        // Deleted or published: its recovery copy goes too, in this one place (#73). A write a
        // writer issued before the drop is ordered before this removal; none is issued after.
        this.removeCopyOf(id)
        for (const listener of [...this.dropListeners]) listener(id)
      },
      hasUnsavedChanges: () => sessions.some((session) => session.hasUnsavedChanges),
    }
  }

  private removeCopyOf(id: string) {
    const removal = this.copies?.remove(id) ?? Promise.resolve()
    this.copyRemovals.set(id, removal)
    void removal.finally(() => {
      if (this.copyRemovals.get(id) === removal) this.copyRemovals.delete(id)
    })
  }

  /**
   * Resolves once the copy of a dropped draft is removed, or after `COPY_REMOVAL_WAIT_MS` at most
   * (a browser whose store does not answer holds nothing up): publish waits for it before the page
   * leaves for the post.
   */
  whenCopyRemoved(id: string): Promise<void> {
    const removal = this.copyRemovals.get(id)
    if (!removal) return Promise.resolve()
    return new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, COPY_REMOVAL_WAIT_MS)
      void removal.finally(() => {
        clearTimeout(timer)
        resolve()
      })
    })
  }

  /**
   * Waits until no upload the draft `draftId` shows is in flight, in every session held for it
   * (`null`: the new draft of `/create`), and answers how many of those it shows cannot be saved
   * (see {@link DraftSession.settleImages}). Publish (#78) calls it before its last save. At once
   * with none failed when nothing is held. Rejects with an `AbortError` when `signal` aborts.
   */
  async settleImages(draftId: string | null, signal?: AbortSignal): Promise<SettledImages> {
    if (signal?.aborted) throw abortError()
    const sessions =
      draftId === null
        ? [this.sessions.get(null)].filter((session) => session !== undefined)
        : this.sessionsOf(draftId)
    const settled = await Promise.all(sessions.map((session) => session.settleImages(signal)))
    const fields = new Set(settled.flatMap((each) => each.fields))
    return {
      failed: settled.reduce((sum, { failed }) => sum + failed, 0),
      fields: (['cover', 'media', 'body'] as const).filter((field) => fields.has(field)),
    }
  }

  private dropSession(session: DraftSession) {
    this.abandonKeptCopy(session)
    // Delete and publish both end here: the draft's uploads end with it, and nothing of it saves.
    session.drop()
    for (const [key, held] of [...this.sessions]) {
      if (held === session) this.sessions.delete(key)
    }
    for (const [key, left] of [...this.handover]) {
      if (left.session !== session) continue
      left.cancel()
      this.handover.delete(key)
    }
  }

  /** Lets sessions save from now on. The browser calls it once the transport exists. */
  enableSaving(saving: DraftSaving) {
    this.saving = saving
    // A copy restored before saving was on (the scope's render comes before the layout's effect).
    for (const session of this.uniqueSessions()) {
      // A session taken over in render, before saving was on, gets this store's writer now.
      session.bindWriter()
      session.startRestore()
    }
  }

  /**
   * Stops saving. Each queue with something unsaved gets one more flush and keeps retrying with
   * its backoff for at most `retryForMs`, then is disposed; a settled queue is disposed at once.
   * Nobody is told how those end: the author is on another page.
   */
  disableSaving(retryForMs: number) {
    this.saving = null
    // A Keep both copy is sent only by a press, and the author has left: none goes now.
    for (const session of [...this.keptCopies.keys()]) this.abandonKeptCopy(session)
    for (const session of this.uniqueSessions()) {
      const queue = session.saveQueue
      if (!queue || queue.isSettled()) {
        session.disposeQueue()
        continue
      }
      // A new draft not answered yet goes under the id minted for it: Back to the entry it was
      // written on asks for that address (see `DraftRouteScope`).
      const id = session.getSnapshot().draftId ?? queue.id
      // Called only after both consts below exist: by the listener or by the timer.
      const finish = () => {
        clearTimeout(deadline)
        unsubscribe()
        if (id !== null && this.handover.get(id)?.session === session) this.handover.delete(id)
        session.disposeQueue()
      }
      const unsubscribe = queue.subscribe(() => {
        const status = queue.getStatus()
        if (!status.unsaved || status.phase === 'stopped') finish()
      })
      const deadline = setTimeout(finish, retryForMs)
      // The next store of this tab takes it over if the author comes back to it meanwhile.
      if (id !== null) {
        this.handover.set(id, {
          session,
          cancel: () => {
            clearTimeout(deadline)
            unsubscribe()
          },
        })
      }
      void queue.flush()
    }
  }

  /** Each session once: a saved new draft is held under `null` and under its id. */
  private uniqueSessions(): DraftSession[] {
    return [...new Set(this.sessions.values())]
  }

  /**
   * Whether leaving now would lose work in any session: an upload the draft shows that is not
   * ready (`imageLeaveRisk`), one session's own save risk, or, when the tab closes, every pending
   * request together over the keepalive budget they share.
   */
  leaveRisk(kind: LeaveKind): boolean {
    const images = this.imageLeaveRisk()
    if (images.uploading + images.failed > 0) return true
    return this.saveLeaveRisk(kind)
  }

  /**
   * The uploads leaving would lose, in every session of the layout: an image on its way would be
   * canceled, and one that failed and is still shown was never added. Each counts once.
   */
  imageLeaveRisk(): ImageLeaveRisk {
    return this.uniqueSessions().reduce(
      (sum, session) => {
        const risk = session.imageLeaveRisk()
        return { uploading: sum.uploading + risk.uploading, failed: sum.failed + risk.failed }
      },
      { uploading: 0, failed: 0 },
    )
  }

  /** Whether leaving now would lose a saved field's change, in any session (see `leaveRisk`) */
  saveLeaveRisk(kind: LeaveKind): boolean {
    const sessions = this.uniqueSessions()
    if (sessions.some((session) => session.leaveRisk(kind))) return true
    if (kind === 'navigate') return false
    const budget = this.saving?.limits.keepaliveMaxBytes
    if (budget === undefined) return false
    const total = sessions.reduce((sum, session) => sum + session.pendingBytes(), 0)
    return total > budget
  }

  /**
   * Whether every session that leaving the create routes puts at risk (`leaveRisk('navigate')`)
   * has its recovery copy written (`onDevice`, #73): only the save is at risk, and the words come
   * back the next time the draft is opened in this browser. False when none is at risk.
   */
  leaveRiskOnDevice(): boolean {
    const atRisk = this.uniqueSessions().filter((session) => session.leaveRisk('navigate'))
    return atRisk.length > 0 && atRisk.every((session) => session.getSnapshot().onDevice)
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
    const held = this.sessions.get(key) ?? this.takeOver(key)
    if (!held) {
      const session = new DraftSession(
        key,
        source && readSource(source),
        this.host,
        this.imagesFactory,
      )
      this.sessions.set(key, session)
      if (key !== null && this.recoveryReads.get(key)?.kind === 'reading') {
        session.markAwaitingRecovery()
      }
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
    return this.sessions.get(key) ?? this.takeOver(key)
  }

  /** Whether the store or the tab's handover holds a session under `id`; takes nothing over. */
  holds(id: string): boolean {
    return this.sessions.has(id) || this.handover.has(id)
  }

  /** Ends every session's uploads: the create layout unmounts. The drafts stay readable. */
  dispose() {
    for (const session of this.sessions.values()) session.disposeImages()
  }
}
