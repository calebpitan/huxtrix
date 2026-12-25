/**
 * Writes one draft session's recovery copy (#73), no React. The session tells it when a saved field
 * changes and when its save status changes; the writer decides when to write and when to remove:
 *
 * - Written at most once a second while the author types, and about a second after the last change.
 * - Written at once when the queue has a new request to send, before it leaves (the status change
 *   that tells of it comes first, in the same task), so the copy holds that request (`pending`).
 * - Written at once when the page is hidden (`writeNow`), before the flush on hide.
 * - Only while something is unsaved. Once the server holds what the editor holds, the copy is
 *   removed if it holds the same.
 * - Never before this page's own read of the draft's copy has finished (`CopyGates`): a copy this
 *   page has not read is neither replaced nor removed.
 * - A draft that stopped for good (published, or no longer there) has its copy removed and gets no
 *   other; a draft never stored that holds nothing has none.
 */
import type { CopyContent, DraftCopies } from './draft-copies'
import type { DraftSaveStatus, SaveRequest, StopReason } from './draft-save-queue'
import { type SavedBodyLimits, isEmptyBody, toSavedBody } from './saved-body'
import { type SavedFieldsWithoutBody, holdsContent } from './saved-fields'

/** The shortest time between two writes while the author types, and the wait after a change. */
export const COPY_WRITE_INTERVAL_MS = 1_000

/** Stops that end a draft for good: nothing will save it again. */
const FINAL_STOPS: ReadonlySet<StopReason> = new Set<StopReason>([
  'draft-published',
  'draft-not-found',
])

/** Whether a stop ends the draft for good. */
export function isFinalStop(status: Pick<DraftSaveStatus, 'phase' | 'reason'> | null): boolean {
  return (
    status?.phase === 'stopped' && status.reason !== undefined && FINAL_STOPS.has(status.reason)
  )
}

/**
 * Whether this page may write or remove a draft's copy. `unread`: its read of the copy has not
 * finished. `free`: it has (or the draft's id was minted on this page). `blocked`: the read found a
 * copy this page did not use (it came after the wait, or a newer version wrote it), which is left
 * for the next load.
 */
export type CopyGate = 'unread' | 'free' | 'blocked'

export interface CopyGates {
  get(id: string): CopyGate
  /** Calls `listener` when the gate of `id` changes; returns the unsubscribe. */
  subscribe(id: string, listener: () => void): () => void
}

/** What the writer reads of its session. */
export interface CopyWriterSource {
  /** The draft's id; for a new draft, the one minted for its first save */
  readonly id: string
  /** The saved fields and the body as the save reads them; the body `undefined` when unreadable */
  read(): { fields: SavedFieldsWithoutBody; body: unknown }
  /** The revision the server last confirmed */
  revision(): number
  status(): DraftSaveStatus
  /** The request in flight or waiting to be sent again */
  pending(): SaveRequest | null
  /** Whether the browser now holds the latest text the server does not */
  setOnDevice(onDevice: boolean): void
  /** Whether the store still holds the session: a dropped one writes nothing, ever */
  held(): boolean
}

export interface DraftCopyWriterOptions {
  copies: DraftCopies
  gates: CopyGates
  source: CopyWriterSource
  bodyLimits: SavedBodyLimits
  /** This writer's name in the copies it writes */
  writer: string
  /** Called once, after the first copy this writer stored */
  onFirstWrite?: () => void
}

interface Content extends CopyContent {
  empty: boolean
}

export class DraftCopyWriter {
  private readonly options: DraftCopyWriterOptions
  private timer: ReturnType<typeof setTimeout> | undefined
  /** Bumped on each change, so a write answered after a later change does not claim it */
  private version = 0
  /** The request the last write carried */
  private lastPending: SaveRequest | null = null
  private wroteOnce = false
  private final = false
  /** Stopped at `draft-published` with the copy kept: removed at `dispose` */
  private keptAtStop = false
  private disposed = false
  /** Waiting for the gate: what to do once this page's read has finished */
  private onFree: (() => void) | null = null
  private unsubscribeGate: (() => void) | undefined

  constructor(options: DraftCopyWriterOptions) {
    this.options = options
  }

  /** A saved field changed. */
  changed(): void {
    if (this.final || this.disposed) return
    this.version += 1
    this.options.source.setOnDevice(false)
    this.timer ??= setTimeout(() => {
      this.timer = undefined
      this.write()
    }, COPY_WRITE_INTERVAL_MS)
  }

  /** The save status changed. */
  statusChanged(): void {
    if (this.final || this.disposed) return
    const { source } = this.options
    const status = source.status()

    if (isFinalStop(status)) {
      source.setOnDevice(false)
      if (status.reason === 'draft-published') {
        // Published elsewhere while this page held the draft: words typed here that the server
        // never took are only here and in the copy. They are written now, if not yet, and the copy
        // stays while this page holds the session (`dispose` removes it). The post's address
        // redirects on the server, so no later load restores it; the 30-day prune takes it if the
        // tab dies first.
        if (this.timer !== undefined) this.write()
        this.final = true
        this.keptAtStop = true
        this.clearTimer()
        return
      }
      this.final = true
      this.clearTimer()
      this.whenFree(() => {
        void this.options.copies.remove(source.id)
      })
      return
    }

    if (!status.unsaved) {
      // The server holds what the editor holds: the copy goes if it holds the same.
      this.clearTimer()
      this.lastPending = null
      source.setOnDevice(false)
      const content = this.content()
      if (content) {
        this.whenFree(() => {
          void this.options.copies.removeIfHolds(source.id, content)
        })
      }
      return
    }

    const pending = source.pending()
    if (pending && pending !== this.lastPending) this.write()
  }

  /** Writes now, whatever the throttle: the page is being hidden. */
  writeNow(): void {
    if (this.final || this.disposed) return
    if (!this.options.source.status().unsaved) return
    this.write()
  }

  /**
   * The session is let go of (the author left the create routes, or the draft was dropped). A copy
   * kept at a `draft-published` stop goes now: nothing will show it again.
   */
  dispose(): void {
    if (
      this.keptAtStop &&
      !this.disposed &&
      this.options.gates.get(this.options.source.id) === 'free'
    ) {
      void this.options.copies.remove(this.options.source.id)
    }
    this.disposed = true
    this.clearTimer()
    this.unsubscribeGate?.()
    this.unsubscribeGate = undefined
    this.onFree = null
  }

  private clearTimer() {
    clearTimeout(this.timer)
    this.timer = undefined
  }

  /** Runs `run` now if this page has read the copy, later once it has, never if it is blocked. */
  private whenFree(run: () => void) {
    const { gates, source } = this.options
    const gate = gates.get(source.id)
    if (gate === 'free') {
      run()
      return
    }
    if (gate === 'blocked') return
    this.onFree = run
    this.unsubscribeGate ??= gates.subscribe(source.id, () => {
      const next = gates.get(source.id)
      if (next === 'unread') return
      this.unsubscribeGate?.()
      this.unsubscribeGate = undefined
      const waiting = this.onFree
      this.onFree = null
      if (next === 'free' && waiting && !this.disposed) waiting()
    })
  }

  private content(): Content | null {
    const { fields, body } = this.options.source.read()
    if (body === undefined) return null
    const saved = toSavedBody(body, this.options.bodyLimits)
    if (saved.kind !== 'body') return null
    return { fields, bodyJson: saved.json, empty: isEmptyBody(saved.value) }
  }

  private write() {
    if (this.final || this.disposed || !this.options.source.held()) return
    this.clearTimer()
    const { copies, source } = this.options
    const content = this.content()
    if (!content) {
      // Too large or too deep to save: no copy either, and the save says why.
      source.setOnDevice(false)
      return
    }
    const revision = source.revision()
    if (revision === 0 && !holdsContent(content.fields, content.empty)) {
      // Never stored and nothing in it: nothing to keep.
      source.setOnDevice(false)
      this.whenFree(() => {
        void copies.remove(source.id)
      })
      return
    }

    // Read now, in this task: the request about to leave is the one the copy holds.
    const pending = source.pending()
    this.lastPending = pending
    const issued = this.version
    this.whenFree(() => {
      void copies
        .write({
          draftId: source.id,
          baseRevision: revision,
          writer: this.options.writer,
          fields: content.fields,
          bodyJson: content.bodyJson,
          pending,
        })
        .then((outcome) => {
          if (this.disposed || this.final) return
          if (outcome.kind !== 'written') {
            source.setOnDevice(false)
            return
          }
          if (issued === this.version && source.status().unsaved) source.setOnDevice(true)
          if (!this.wroteOnce) {
            this.wroteOnce = true
            this.options.onFirstWrite?.()
          }
        })
    })
  }
}
