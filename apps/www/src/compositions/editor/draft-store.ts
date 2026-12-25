import type { ImageListing, ImageRef, SessionImages } from '@/lib/uploads/images'

import { type LiveImages, liveImages } from './live-images'

/**
 * The drafts the create routes hold in memory, one session per draft. No React here: the provider
 * owns one store for as long as the create layout stays mounted, and each route's `DraftScope`
 * opens the session of its draft. Nothing is kept at module level, so two providers (two tabs'
 * renders on one server, two tests) never share a session.
 */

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
  /**
   * How many uploads of this session have become ready. A ready upload changes what a save writes
   * for a node that did not change, so the save (#71) treats a new count as a change of the body.
   */
  readonly readyImages: number
}

/**
 * Builds a session's images: the resolver and its uploads. The store's owner passes one, since it
 * holds the transport; without one a session has no images, and nothing offers an upload.
 */
export type SessionImagesFactory = (options: {
  session: DraftSession
  listing: ImageListing | null
  onBodyChanged: () => void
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
      readyImages: 0,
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
    readyImages: 0,
  }
}

/** A new draft holds no stored image; a copy says what the server listed, or nothing is known. */
function listingOf(copy: DraftCopy | undefined): ImageListing | null {
  if (!copy) return { images: [], complete: true }
  return copy.images ?? null
}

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

  constructor(key: DraftKey, copy: DraftCopy | undefined, imagesFactory?: SessionImagesFactory) {
    this.key = key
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
  get images(): SessionImages | null {
    const factory = this.imagesFactory
    if (!factory) return null
    this.liveImages ??= liveImages(() =>
      factory({
        session: this,
        listing: this.listing,
        onBodyChanged: () => this.set({ readyImages: this.snapshot.readyImages + 1 }),
      }),
    )
    return this.liveImages
  }

  /**
   * Stops every upload of the session and releases its previews. Another module may call it: the
   * create layout when it unmounts, the drafts list when a draft is deleted.
   */
  readonly disposeImages = () => {
    this.liveImages?.end()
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

  /** Whether the draft differs from what the server holds (or from empty, before any save). */
  get hasUnsavedChanges() {
    const { draft, savedDraft } = this.snapshot
    return !draftsEqual(draft, savedDraft ?? initialDraft)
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
    const next = { ...this.draftRef.current, ...partial }
    this.draftRef.current = next
    this.set({ draft: next })
  }

  readonly setContent = (body: string) => {
    this.updateDraft({ body })
  }

  readonly markSaved = () => {
    this.set({ savedDraft: snapshotDraft(this.draftRef.current) })
  }

  readonly toggleMode = () => {
    this.set({ mode: this.snapshot.mode === 'edit' ? 'preview' : 'edit' })
  }

  /**
   * Replaces the session with `copy`, in place, without notifying: only the store calls it, and
   * only when no scope reads the session (see {@link DraftStore.open}).
   */
  loadSilently(copy: DraftCopy) {
    this.snapshot = snapshotFrom(this.snapshot.draftId, copy)
    this.draftRef.current = this.snapshot.draft
    this.listing = listingOf(copy)
    this.liveImages?.setListing(this.listing)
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

  constructor(private readonly imagesFactory?: SessionImagesFactory) {}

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
      const session = new DraftSession(key, source && readSource(source), this.imagesFactory)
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

  /** Ends every session's uploads: the create layout unmounts. The drafts stay readable. */
  dispose() {
    for (const session of this.sessions.values()) session.disposeImages()
  }
}
