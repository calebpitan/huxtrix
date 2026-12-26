/**
 * Writes one draft session's recovery copy (#73), no React. The session tells it when a saved field
 * changes and when its save status changes; the writer decides when to write and when to remove:
 *
 * - Written at most once a second while the author types, and about a second after the last change.
 * - Written at once when the queue has a new request to send, before it leaves (the status change
 *   that tells of it comes first, in the same task), so the copy holds that request (`pending`).
 * - Written at once when the page is hidden (`writeNow`), and again by the flush on hide when it
 *   makes a request: blind puts, issued in that task, so they can commit before the page goes.
 *   What a blind put gives up is a copy another page wrote since this page's last write (or its
 *   read, before it has written). After a write answered `kept` (the slot is on a newer base or
 *   version) it does not write blind: it reads first, and keeps that copy again.
 * - Only while something is unsaved. Once the server holds what the editor holds, the copy is
 *   removed if it holds the same.
 * - Never before this page's own read of the draft's copy has finished (`CopyGates`): a copy this
 *   page has not read is neither replaced nor removed.
 * - A draft no longer there has its copy removed and gets no other. A draft published elsewhere
 *   keeps the copy of the words typed here while the page holds it. A draft never stored that holds
 *   nothing has none.
 * - `onDevice` stays true from the first copy of an unsaved change while the writer keeps up (a
 *   write is due or done): a keystroke does not turn it off. A failed or kept write, text too large
 *   to copy, or the server holding the text does.
 */
import type { CopyContent, DraftCopies } from './draft-copies'
import { type DraftSaveStatus, type SaveRequest, isFinalStop } from './draft-save-queue'
import { type SavedBodyLimits, isEmptyBody, toSavedBody } from './saved-body'
import { type SavedFieldsWithoutBody, holdsContent } from './saved-fields'

/** The shortest time between two writes while the author types, and the wait after a change. */
export const COPY_WRITE_INTERVAL_MS = 1_000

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
  /** The request the last write carried */
  private lastPending: SaveRequest | null = null
  private wroteOnce = false
  /** The last write was answered `kept`: the slot holds a copy this page must not replace */
  private keptLast = false
  /** Inside the hide handler's task: writes are blind (see `writeNow`) */
  private hiding = false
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
    // `onDevice` stays as it is: the write due in a second keeps the copy at most that far behind.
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

  /**
   * Writes now, whatever the throttle: the page is being hidden. Every write until this task ends
   * (this one, and the one the flush on hide makes when it builds a request) is blind: a put in
   * this task with no read first, committed, so it can finish before the page goes.
   */
  writeNow(): void {
    if (this.final || this.disposed) return
    if (!this.options.source.status().unsaved) return
    if (!this.hiding) {
      this.hiding = true
      setTimeout(() => {
        this.hiding = false
      }, 0)
    }
    this.write()
  }

  /**
   * Removes the copy whatever it holds, once this page may (the gate): the author chose the
   * server's text over what the copy holds (#72's "use the saved version"), so no later load may
   * restore it. The session turns `onDevice` off. The writer stays ready: the next change writes a
   * copy again. A disposed writer is never asked: the session lets go of its writer as it disposes
   * it (`disposeQueue`, `dispose`, `bindWriter`).
   */
  discard(): void {
    const { copies, source } = this.options
    this.clearTimer()
    this.lastPending = null
    this.keptLast = false
    this.whenFree(() => {
      void copies.remove(source.id)
    })
  }

  /**
   * Passes this writer's state to `next`, which writes the same session's copy from now on (a
   * session taken over by another store), and goes. The copy stays. (No write is due then: the
   * flush on leave made a request, and that status change wrote the copy.) The last request is not
   * passed on: at worst `next` writes the same request into the copy once more.
   */
  handOver(next: DraftCopyWriter): void {
    next.wroteOnce = this.wroteOnce
    next.keptLast = this.keptLast
    next.final = this.final
    next.keptAtStop = this.keptAtStop
    this.dispose({ keepCopy: true })
  }

  /**
   * The session is let go of (the author left the create routes, or the draft was dropped). A copy
   * kept at a `draft-published` stop goes now: nothing will show it again.
   */
  dispose(options: { keepCopy?: boolean } = {}): void {
    if (
      !options.keepCopy &&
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
    // Not after a `kept`: that copy was written since this page's last write, and stays.
    const blind = this.hiding && !this.keptLast
    this.whenFree(() => {
      void copies
        .write(
          {
            draftId: source.id,
            baseRevision: revision,
            writer: this.options.writer,
            fields: content.fields,
            bodyJson: content.bodyJson,
            pending,
          },
          { blind },
        )
        .then((outcome) => {
          if (this.disposed || this.final) return
          if (outcome.kind === 'kept') this.keptLast = true
          if (outcome.kind !== 'written') {
            source.setOnDevice(false)
            return
          }
          this.keptLast = false
          if (source.status().unsaved) source.setOnDevice(true)
          if (!this.wroteOnce) {
            this.wroteOnce = true
            this.options.onFirstWrite?.()
          }
        })
    })
  }
}
