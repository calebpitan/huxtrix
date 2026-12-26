/**
 * The save queue of one draft session: it decides when to save, what to send, and what the author
 * is told. Pure TypeScript, no React and no tRPC: the transport, the network state and the save ids
 * are passed in, and the timers are the global ones, so a test drives it with fake timers.
 *
 * The rules, each pinned by `draft-save-queue.test.ts`:
 *
 * - A change is sent `SAVE_DELAY_MS` after the last change, and at least every `SAVE_MAX_WAIT_MS`
 *   from the first unsaved one, however fast the author types.
 * - One request is in flight at a time. Changes made meanwhile go in the next request, built when
 *   the first is answered, against what that answer confirmed.
 * - A request that got no answer is retried as the same frozen object: same save id, same base,
 *   same changes. The server applies a save id once, so a retry of a write that landed cannot
 *   apply anything twice, and cannot carry new changes the server would then ignore.
 * - A first save sends every saved field; later saves send only the fields that differ from what
 *   the server last confirmed to this tab, on the revision it confirmed.
 * - No answer, a timeout, 5xx, 408, 429 and 499 are retried, with backoff. Every refusal stops the
 *   queue: nothing retries it. A refusal the author can fix by editing resumes on that edit.
 * - While the browser says it is offline nothing is sent; `online` resumes at once.
 */
import type { ErrorReason } from '@hux/trpc'

import {
  EMPTY_SAVED_BODY_JSON,
  type SavedBodyLimits,
  type SavedBodyResult,
  isEmptyBody,
  jsonEqual,
  toSavedBody,
  utf8Length,
} from './saved-body'
import {
  type SaveChanges,
  type SavedFieldName,
  type SavedFields,
  type SavedFieldsWithoutBody,
  allFieldsWithoutBody,
  applyChanges,
  diffFieldsWithoutBody,
  holdsContent,
} from './saved-fields'
import type { SavedRevisions } from './saved-revisions'

/** How long after the last change a save is sent */
export const SAVE_DELAY_MS = 3_000
/** The longest a change waits, from the first unsaved change, however fast the author types */
export const SAVE_MAX_WAIT_MS = 60_000
/** The first wait before a retry; each retry doubles it */
export const RETRY_BASE_MS = 1_000
/** The longest wait before a retry */
export const RETRY_MAX_MS = 30_000
/** How long a request may go unanswered before it is aborted and retried */
export const REQUEST_TIMEOUT_MS = 30_000
/** The jitter on each retry wait, as a fraction of it either way */
export const RETRY_JITTER = 0.2

/** A ULID's length, for measuring a request before it has its ids */
const ULID_PLACEHOLDER = '0'.repeat(26)

/** A body's JSON and its UTF-8 length, as `toSavedBody` measured them */
export interface MeasuredBody {
  json: string
  bytes: number
}

/**
 * The UTF-8 length of `JSON.stringify({ json: request })`: what superjson's serialisation of the
 * plain-JSON request is, and what tRPC's `httpLink` sends as the body of a mutation. The body's
 * JSON is not encoded a second time: its measured length is added to the rest.
 */
export function encodedRequestBytes(request: SaveRequest, body: MeasuredBody | undefined): number {
  const { body: _body, ...rest } = request.changes
  const head = utf8Length(JSON.stringify({ json: { ...request, changes: rest } }))
  if (body === undefined) return head
  const key = Object.keys(rest).length > 0 ? ',"body":' : '"body":'
  return head + key.length + body.bytes
}

/** Exactly `draft.save`'s input. Frozen once built: a retry sends this same object. */
export interface SaveRequest {
  readonly id: string
  readonly baseRevision: number
  readonly saveId: string
  readonly changes: Readonly<SaveChanges>
}

/**
 * Every reason `draft.save` can refuse a save with, read from the server's list: the draft errors,
 * and the two the request guards answer before the procedure runs. A reason added to the server's
 * list is added here, and `STOP_REASON_COPY` stops compiling until it has a message.
 */
export type DraftSaveRefusal = Extract<
  ErrorReason,
  `draft-${string}` | 'input-too-deep' | 'request-too-large'
>

/** Why the queue stopped: a refusal the server answers, or one the queue finds before sending. */
export type StopReason =
  | DraftSaveRefusal
  /** The server holds a newer revision; its copy comes with the answer */
  | 'conflict'
  /** UNAUTHORIZED: the session ended */
  | 'signed-out'
  /** A refusal with no reason: invalid input, which only a defect in the page sends */
  | 'bad-input'

/** Stops that end a draft for good: nothing will save it from this page again. */
export const FINAL_STOP_REASONS: ReadonlySet<StopReason> = new Set<StopReason>([
  'draft-published',
  'draft-not-found',
])

/** Whether `status` is stopped for good (see `FINAL_STOP_REASONS`). */
export function isFinalStop(
  status: { phase: DraftSavePhase; reason?: StopReason } | null,
): boolean {
  return (
    status?.phase === 'stopped' &&
    status.reason !== undefined &&
    FINAL_STOP_REASONS.has(status.reason)
  )
}

/** What the transport makes of one attempt. It never throws: a throw counts as no answer. */
export type SaveOutcome =
  | { kind: 'saved'; id: string; revision: number; created: boolean; savedAt: Date }
  /** No answer, a timeout, 5xx, 408, 429 or 499: the same request may be sent again */
  | { kind: 'retry' }
  /** The server refused the request and applied nothing */
  | { kind: 'refused'; reason: StopReason; conflict?: unknown }

export interface SaveTransport {
  send(request: SaveRequest, options: { signal: AbortSignal }): Promise<SaveOutcome>
}

/** What the queue reads when it builds a request; never per keystroke. */
export interface DraftSaveSource {
  fields: SavedFieldsWithoutBody
  /**
   * The editor's value, read as plain data. `undefined` while the session holds a body issue: the
   * body is then neither compared nor sent.
   */
  body: unknown
}

export interface QueueEnv {
  isOnline(): boolean
  /** Calls `listener` on each `online` event; returns the unsubscribe */
  onOnline(listener: () => void): () => void
  /** A number in [0, 1), for the retry jitter */
  random(): number
  /** A new save id (a ULID) */
  newSaveId(): string
}

export interface DraftSaveQueueOptions {
  /** The draft's id; `null` for a new draft until `setId` */
  draftId: string | null
  /** The revision the server last confirmed to this tab; 0 for a draft it does not hold */
  revision: number
  /** The fields the server last confirmed to this tab, or a new draft's */
  confirmed: SavedFields
  read: () => DraftSaveSource
  transport: SaveTransport
  env: QueueEnv
  bodyLimits: SavedBodyLimits
  /** The most bytes a request sent with `keepalive` may have; for `leaveRisk` */
  keepaliveMaxBytes: number
  /** The tab's record of saved revisions; updated as requests go and are answered */
  record?: SavedRevisions
  /**
   * A request an earlier page sent and may not have seen answered (its recovery copy's, #73): the
   * queue holds it as a request to send again, the same object with the same save id, and sends it
   * first. The server applies a save id once, so it answers `saved` whether or not it landed.
   */
  resend?: SaveRequest
  onSaved?: (answer: SavedAnswer) => void
  /**
   * Sends only when asked: on `flush`, `retry` and `requestStored`. No timer sends a change, a
   * request that got no answer waits for the next `flush` instead of its backoff, and `online`
   * sends nothing. For a save only a press may send (#72's Keep both copy).
   */
  manual?: boolean
}

export type DraftSavePhase =
  | 'new'
  | 'saved'
  | 'waiting'
  | 'saving'
  | 'failed'
  | 'offline'
  | 'stopped'

export interface DraftSaveStatus {
  readonly phase: DraftSavePhase
  /** Set when `phase` is `stopped` */
  readonly reason?: StopReason
  /** The server's copy, when the reason is `conflict` */
  readonly conflict?: unknown
  /** The revision the server last confirmed */
  readonly revision: number
  /** Something is not saved yet: changes waiting, a request in flight, or one to retry */
  readonly unsaved: boolean
  /**
   * The problem saving has had since the last confirmed save, kept through the retries in between
   * (their `saving` phases included) until a save is confirmed: `stopped` while stopped. Absent
   * when there is none. What the author is shown and told about a failure reads this, so a retry
   * neither hides the notice nor announces it again.
   */
  readonly trouble?: SaveTrouble
}

/** See `DraftSaveStatus.trouble`. */
export type SaveTrouble = 'failed' | 'offline' | 'stopped'

/** A confirmed save, as the queue tells its owner. */
export interface SavedAnswer {
  id: string
  revision: number
  /** A first save (revision 0 to 1), as far as the client can tell */
  created: boolean
  /** The server's time of the save */
  savedAt: Date
  /** The saved fields the server now holds, this save's changes applied */
  confirmed: SavedFields
}

export type FlushResult =
  | { ok: true }
  | { ok: false; reason: 'stopped'; stop: StopReason }
  /**
   * `paused`: saving is paused (`pause`); `disposed`: the queue was dropped with something unsaved,
   * which it will never send
   */
  | { ok: false; reason: 'failed' | 'offline' | 'timeout' | 'paused' | 'disposed' }

/** Refusals the author fixes by editing: the queue resumes when one of these fields changes */
const RESUMED_BY: Partial<Record<StopReason, readonly SavedFieldName[]>> = {
  'draft-too-large': ['body'],
  'request-too-large': ['body'],
  'draft-body-too-deep': ['body'],
  'input-too-deep': ['body'],
  'draft-image-not-usable': ['coverAssetId', 'media'],
  'draft-space-not-found': ['spaceId'],
}

/** Refusals `retry()` sends again: the refused request was not applied, so a new one is built */
const RETRIED_BY_HAND: readonly StopReason[] = ['signed-out', 'draft-limit-reached']

interface FlushWaiter {
  resolve: (result: FlushResult) => void
  timer: ReturnType<typeof setTimeout> | undefined
}

interface Built {
  request: SaveRequest
  /** The body's JSON when the request carries the body */
  bodyJson: string | undefined
  /** `encodedRequestBytes` of the request */
  bytes: number
}

/** A request as the queue holds it, its body measured as `toSavedBody` would. */
function measured(request: SaveRequest): Built {
  const body = request.changes.body
  if (body === undefined)
    return { request, bodyJson: undefined, bytes: encodedRequestBytes(request, undefined) }
  const json = JSON.stringify(body)
  return {
    request,
    bodyJson: json,
    bytes: encodedRequestBytes(request, { json, bytes: utf8Length(json) }),
  }
}

export class DraftSaveQueue {
  private draftId: string | null
  private confirmed: SavedFields
  /** `JSON.stringify(confirmed.body)`, for the fast comparison */
  private confirmedBodyJson: string
  private currentRevision: number

  private readonly options: DraftSaveQueueOptions

  /** Changes made since the last request was built */
  private dirty = false
  private firstDirtyAt: number | null = null
  private lastChangeAt = 0
  private sendTimer: ReturnType<typeof setTimeout> | undefined

  private inFlight: { built: Built; controller: AbortController } | null = null
  /** A request that got no answer, sent again as is */
  private retryRequest: Built | null = null
  private attempts = 0
  private retryTimer: ReturnType<typeof setTimeout> | undefined
  private offline = false
  private unsubscribeOnline: (() => void) | undefined

  private stop: { reason: StopReason; conflict?: unknown } | null = null

  private status: DraftSaveStatus
  private readonly listeners = new Set<() => void>()
  private waiters: FlushWaiter[] = []
  private disposed = false
  /** `pause` was called and `resume` not yet */
  private paused = false
  private idleWaiters: Array<() => void> = []
  /** A request failed or the browser went offline since the last confirmed save */
  private lastTrouble: 'failed' | 'offline' | null = null
  /** `requestStored` was called: a first save goes even when the draft holds nothing */
  private storeEvenEmpty = false

  constructor(options: DraftSaveQueueOptions) {
    this.options = options
    this.draftId = options.draftId
    this.currentRevision = options.revision
    this.confirmed = options.confirmed
    this.confirmedBodyJson = JSON.stringify(options.confirmed.body)
    if (options.resend) this.retryRequest = measured(options.resend)
    this.status = this.computeStatus()
  }

  /** The request in flight or waiting to be sent again, frozen; `null` when there is none. */
  get pendingRequest(): SaveRequest | null {
    return (this.inFlight?.built ?? this.retryRequest)?.request ?? null
  }

  get revision(): number {
    return this.currentRevision
  }

  getStatus(): DraftSaveStatus {
    return this.status
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /** Nothing unsaved and nothing in flight */
  isSettled(): boolean {
    return !this.hasUnsaved()
  }

  /**
   * Would leaving now lose work? True while something is unsaved and either a send on leave will
   * not get through (the phase is failed, offline or stopped), or the request that would carry it
   * is over the keepalive budget, so a closing tab cancels it.
   *
   * With a request in flight or waiting to be retried, it is that request that is measured, and
   * any change made since it was built is a risk by itself: nothing more is sent until it is
   * answered, so closing the tab now loses that change. Otherwise the request that would be built
   * now is measured; building it here takes no save id and changes no state.
   */
  leaveRisk(): boolean {
    if (!this.hasUnsaved()) return false
    // Offline before the queue has tried to send (its phase is still waiting): nothing can go.
    if (!this.options.env.isOnline()) return true
    const { phase } = this.status
    if (phase === 'failed' || phase === 'offline' || phase === 'stopped') return true

    const pending = this.inFlight?.built ?? this.retryRequest
    if (pending && this.dirty) return true

    const bytes = this.leaveRequestBytes()
    return bytes === 'stop' || bytes > this.options.keepaliveMaxBytes
  }

  /**
   * Is something unsaved that the queue cannot send by itself now: the phase is failed, offline or
   * stopped, or the request it would build stops. Leaving the create routes while the page stays
   * open loses that, and nothing else: everything else is sent after the leave.
   */
  sendBlocked(): boolean {
    if (!this.hasUnsaved()) return false
    if (!this.options.env.isOnline()) return true
    const { phase } = this.status
    if (phase === 'failed' || phase === 'offline' || phase === 'stopped') return true
    return this.leaveRequestBytes() === 'stop'
  }

  /**
   * The bytes of the request a leave depends on: the one in flight or waiting to be retried, or
   * else the one that would be built now. 0 when nothing would be sent. The store adds these up
   * across its sessions, since every request sent with `keepalive` shares one budget.
   */
  pendingBytes(): number {
    if (!this.hasUnsaved()) return 0
    const bytes = this.leaveRequestBytes()
    return bytes === 'stop' ? 0 : bytes
  }

  /**
   * Stops for good: no timer fires again, nothing more is sent, and no listener is told anything.
   * A request in flight is left to finish, and its answer still settles the tab's revision record.
   * Waiting flushes are answered with what holds now.
   */
  dispose(): void {
    this.disposed = true
    clearTimeout(this.sendTimer)
    this.sendTimer = undefined
    this.clearRetryTimer()
    this.unsubscribeOnline?.()
    this.unsubscribeOnline = undefined
    this.listeners.clear()
    for (const waiter of [...this.waiters]) {
      this.settleWaiter(waiter, this.flushResultNow() ?? { ok: false, reason: 'disposed' })
    }
    this.answerIdleWaiters()
  }

  /**
   * Stops sending until `resume`: no timer sends, and neither does a flush, a retry, `online` or
   * `requestStored`. A request already in flight is left to be answered (see `whenIdle`). Changes
   * are still taken in (`markChanged`) and stay unsaved.
   */
  pause(): void {
    if (this.paused || this.disposed) return
    this.paused = true
    clearTimeout(this.sendTimer)
    this.sendTimer = undefined
    this.clearRetryTimer()
    this.update()
  }

  /** Goes on as before `pause`: a request to retry is sent, unsent changes at their due time. */
  resume(): void {
    if (!this.paused || this.disposed) return
    this.paused = false
    if (this.stop || this.inFlight) {
      this.update()
      return
    }
    if (this.retryRequest) this.sendRetry()
    else if (this.dirty && !this.offline) this.armSendTimer()
    this.update()
  }

  /** Resolves once no request is in flight: at once when none is. Never rejects. */
  whenIdle(): Promise<void> {
    if (!this.inFlight || this.disposed) return Promise.resolve()
    return new Promise((resolve) => {
      this.idleWaiters.push(resolve)
    })
  }

  private answerIdleWaiters() {
    if (this.inFlight && !this.disposed) return
    const waiting = this.idleWaiters
    this.idleWaiters = []
    for (const resolve of waiting) resolve()
  }

  /** What `leaveRisk` and `pendingBytes` measure, or `stop` when a build now would stop. */
  private leaveRequestBytes(): number | 'stop' {
    const pending = this.inFlight?.built ?? this.retryRequest
    if (pending) return pending.bytes

    const composed = this.compose()
    if (composed.kind === 'nothing') return 0
    if (composed.kind === 'stop') return 'stop'
    return encodedRequestBytes(
      {
        id: this.draftId ?? ULID_PLACEHOLDER,
        baseRevision: this.currentRevision,
        saveId: ULID_PLACEHOLDER,
        changes: composed.changes,
      },
      composed.body,
    )
  }

  /**
   * A saved field changed. Cheap: nothing is read or serialised here. `field` says which, so a
   * stop the author fixes by editing that field can resume; without it, any.
   */
  markChanged(field?: SavedFieldName): void {
    const now = Date.now()
    this.lastChangeAt = now
    this.firstDirtyAt ??= now
    this.dirty = true

    if (this.stop) {
      const resumedBy = RESUMED_BY[this.stop.reason]
      if (resumedBy && (field === undefined || resumedBy.includes(field))) {
        this.stop = null
      }
    }

    if (!this.stop && !this.inFlight && !this.retryRequest && !this.offline) this.armSendTimer()
    this.update()
  }

  /** Sends now, or right after the request in flight is answered, and reports how that went. */
  flush(options: { timeoutMs?: number } = {}): Promise<FlushResult> {
    // Dropped or paused: nothing will be sent, so the answer is now.
    if (this.disposed || this.paused) {
      return Promise.resolve(this.flushResultNow() ?? { ok: false, reason: 'paused' })
    }
    // No `online` event reaches a manual queue: whether it is online is read as it sends.
    if (this.options.manual) this.offline = false
    if (this.hasUnsaved() && !this.stop && !this.inFlight) {
      if (this.retryRequest) {
        this.clearRetryTimer()
        this.sendRetry()
      } else {
        this.sendNow()
      }
    }

    const now = this.flushResultNow()
    if (now) return Promise.resolve(now)

    return new Promise<FlushResult>((resolve) => {
      const waiter: FlushWaiter = { resolve, timer: undefined }
      if (options.timeoutMs !== undefined) {
        waiter.timer = setTimeout(() => {
          this.settleWaiter(waiter, { ok: false, reason: 'timeout' })
        }, options.timeoutMs)
      }
      this.waiters.push(waiter)
    })
  }

  /**
   * Try again: a failed request is sent at once, unchanged. A queue stopped because the author was
   * signed out or had too many drafts builds a new request and sends it.
   */
  retry(): void {
    if (this.stop) {
      if (!RETRIED_BY_HAND.includes(this.stop.reason)) return
      this.stop = null
      this.dirty = true
      this.firstDirtyAt ??= Date.now()
      this.sendNow()
      this.update()
      return
    }

    if (this.retryRequest && !this.inFlight) {
      this.clearRetryTimer()
      this.sendRetry()
    }
  }

  /** The draft's id: the one it was given, or the one minted for a new draft. */
  get id(): string | null {
    return this.draftId
  }

  /**
   * The draft must be stored now (an image is about to be uploaded for it): unless the server has
   * confirmed a revision already, a first save is sent at once, without waiting for the delay and
   * even when the draft holds no text. It carries what a first save carries. Offline, it waits for
   * `online`; a request that got no answer is sent again at once. A stop that `retry()` lifts
   * (signed out, too many drafts) is lifted; any other stop stays, and the caller reads it from the
   * status.
   */
  requestStored(): void {
    if (this.disposed || this.currentRevision > 0) return
    this.storeEvenEmpty = true

    if (this.stop) {
      this.retry()
      return
    }
    if (this.inFlight) return
    if (this.retryRequest) {
      this.clearRetryTimer()
      this.sendRetry()
      this.update()
      return
    }

    const now = Date.now()
    this.lastChangeAt = now
    this.firstDirtyAt ??= now
    this.dirty = true
    this.sendNow()
    this.update()
  }

  /** Gives a new draft its id. Changes held for it are sent at their due time. */
  setId(id: string): void {
    if (this.draftId !== null) throw new Error('This draft already has an id')
    this.draftId = id
    if (this.dirty && !this.stop && !this.inFlight && !this.offline) this.armSendTimer()
  }

  /**
   * Makes `confirmed` at `revision` what the server holds, as a newer copy loaded for an idle
   * session does, or #72's resolution of a conflict. A conflict stop is lifted; nothing is sent
   * until the next change.
   */
  rebase(options: { revision: number; confirmed: SavedFields }): void {
    if (this.inFlight) throw new Error('A request is in flight')
    this.clearRetryTimer()
    this.retryRequest = null
    this.attempts = 0
    this.currentRevision = options.revision
    this.confirmed = options.confirmed
    this.confirmedBodyJson = JSON.stringify(options.confirmed.body)
    if (this.stop?.reason === 'conflict') this.stop = null
    this.update()
  }

  private hasUnsaved(): boolean {
    return this.dirty || this.inFlight !== null || this.retryRequest !== null
  }

  private computeStatus(): DraftSaveStatus {
    const status = this.computePhase()
    const trouble: SaveTrouble | null = this.stop ? 'stopped' : this.lastTrouble
    return trouble ? { ...status, trouble } : status
  }

  private computePhase(): DraftSaveStatus {
    const unsaved = this.hasUnsaved()
    const revision = this.currentRevision

    if (this.stop) {
      return {
        phase: 'stopped',
        reason: this.stop.reason,
        ...(this.stop.reason === 'conflict' ? { conflict: this.stop.conflict } : {}),
        revision,
        unsaved,
      }
    }
    if (this.offline) return { phase: 'offline', revision, unsaved }
    // A retry going out clears nothing: from the first failed attempt until a save is confirmed,
    // the draft is failed for the header, the notice, the announcer and the leave checks.
    if (this.inFlight) return { phase: this.lastTrouble ? 'failed' : 'saving', revision, unsaved }
    if (this.retryRequest) return { phase: 'failed', revision, unsaved }
    if (this.dirty) return { phase: 'waiting', revision, unsaved }
    return { phase: revision > 0 ? 'saved' : 'new', revision, unsaved }
  }

  /** Recomputes the status, tells the listeners if it changed, and answers pending flushes. */
  private update() {
    // No trouble when nothing is unsaved and the browser is online: a change reverted while a save
    // could not go is not a failure, and the next attempt is an ordinary one.
    if (this.lastTrouble && !this.offline && !this.hasUnsaved()) this.lastTrouble = null
    const next = this.computeStatus()
    const previous = this.status
    const changed =
      next.phase !== previous.phase ||
      next.reason !== previous.reason ||
      next.conflict !== previous.conflict ||
      next.revision !== previous.revision ||
      next.unsaved !== previous.unsaved ||
      next.trouble !== previous.trouble

    if (changed) {
      this.status = next
      for (const listener of this.listeners) listener()
    }

    const result = this.flushResultNow()
    if (result) for (const waiter of [...this.waiters]) this.settleWaiter(waiter, result)
  }

  /** What a flush reports now, or `undefined` while it must wait */
  private flushResultNow(): FlushResult | undefined {
    if (!this.hasUnsaved()) return { ok: true }
    if (this.disposed) return { ok: false, reason: 'disposed' }
    if (this.stop) return { ok: false, reason: 'stopped', stop: this.stop.reason }
    if (this.paused && !this.inFlight) return { ok: false, reason: 'paused' }
    if (this.offline) return { ok: false, reason: 'offline' }
    if (this.retryRequest && !this.inFlight) return { ok: false, reason: 'failed' }
    return undefined
  }

  private settleWaiter(waiter: FlushWaiter, result: FlushResult) {
    const index = this.waiters.indexOf(waiter)
    if (index === -1) return
    this.waiters.splice(index, 1)
    clearTimeout(waiter.timer)
    waiter.resolve(result)
  }

  private armSendTimer() {
    clearTimeout(this.sendTimer)
    if (this.disposed || this.paused || this.options.manual) return
    const dueAt = Math.min(
      this.lastChangeAt + SAVE_DELAY_MS,
      (this.firstDirtyAt ?? this.lastChangeAt) + SAVE_MAX_WAIT_MS,
    )
    this.sendTimer = setTimeout(
      () => {
        this.sendTimer = undefined
        this.sendNow()
      },
      Math.max(0, dueAt - Date.now()),
    )
  }

  private clearRetryTimer() {
    clearTimeout(this.retryTimer)
    this.retryTimer = undefined
  }

  /** Builds a request from what changed and sends it, when nothing holds it back. */
  private sendNow() {
    clearTimeout(this.sendTimer)
    this.sendTimer = undefined
    if (this.disposed || this.paused) return
    if (this.inFlight || this.retryRequest || this.stop || !this.dirty) return

    const outcome = this.build()
    if (outcome.kind === 'nothing') {
      this.dirty = false
      this.firstDirtyAt = null
      this.update()
      return
    }
    if (outcome.kind === 'stop') {
      this.stop = { reason: outcome.reason }
      this.update()
      return
    }
    if (outcome.kind === 'hold') return

    if (!this.options.env.isOnline()) {
      this.goOffline()
      return
    }

    this.dirty = false
    this.firstDirtyAt = null
    this.send(outcome.built)
  }

  private sendRetry() {
    const built = this.retryRequest
    if (!built || this.inFlight || this.stop || this.paused || this.disposed) return
    if (!this.options.env.isOnline()) {
      this.goOffline()
      return
    }
    this.retryRequest = null
    this.send(built)
  }

  /**
   * What a request built now would change, read from the source. Takes no save id and changes no
   * state, so `leaveRisk` can call it too.
   */
  private compose():
    | { kind: 'nothing' }
    | { kind: 'stop'; reason: StopReason }
    | { kind: 'changes'; changes: SaveChanges; body: MeasuredBody | undefined } {
    const source = this.options.read()
    const first = this.currentRevision === 0

    let body: Extract<SavedBodyResult, { kind: 'body' }> | undefined
    if (source.body !== undefined) {
      const saved = toSavedBody(source.body, this.options.bodyLimits)
      if (saved.kind === 'too-deep') return { kind: 'stop', reason: 'draft-body-too-deep' }
      if (saved.kind === 'too-large') return { kind: 'stop', reason: 'draft-too-large' }
      body = saved
    }

    if (first) {
      const empty = !holdsContent(source.fields, body === undefined || isEmptyBody(body.value))
      if (empty && !this.storeEvenEmpty) {
        return { kind: 'nothing' }
      }
      const changes = allFieldsWithoutBody(source.fields)
      // The server refuses a first save that names an image: an image is uploaded to a draft that
      // exists. What the cover and the gallery hold goes in the next save, once this one is in.
      changes.coverAssetId = null
      changes.media = []
      changes.body = body?.value ?? []
      return {
        kind: 'changes',
        changes,
        body: body ?? { json: EMPTY_SAVED_BODY_JSON, bytes: EMPTY_SAVED_BODY_JSON.length },
      }
    }

    const changes = diffFieldsWithoutBody(source.fields, this.confirmed)
    let sentBody: MeasuredBody | undefined
    if (body && !this.bodyEqualsConfirmed(body)) {
      changes.body = body.value
      sentBody = body
    }
    if (Object.keys(changes).length === 0) return { kind: 'nothing' }
    return { kind: 'changes', changes, body: sentBody }
  }

  private build():
    | { kind: 'nothing' }
    | { kind: 'hold' }
    | { kind: 'stop'; reason: StopReason }
    | { kind: 'request'; built: Built } {
    const composed = this.compose()
    if (composed.kind !== 'changes') return composed
    if (this.draftId === null) return { kind: 'hold' }

    const changes = Object.freeze(composed.changes)
    const request: SaveRequest = Object.freeze({
      id: this.draftId,
      baseRevision: this.currentRevision,
      saveId: this.options.env.newSaveId(),
      changes,
    })
    return {
      kind: 'request',
      built: {
        request,
        bodyJson: composed.body?.json,
        bytes: encodedRequestBytes(request, composed.body),
      },
    }
  }

  private bodyEqualsConfirmed(body: Extract<SavedBodyResult, { kind: 'body' }>): boolean {
    return body.json === this.confirmedBodyJson || jsonEqual(body.value, this.confirmed.body)
  }

  private goOffline() {
    this.offline = true
    this.lastTrouble = 'offline'
    if (this.disposed) return
    // A manual queue learns it is back online at the next flush, which looks again.
    if (!this.options.manual) {
      this.unsubscribeOnline ??= this.options.env.onOnline(this.handleOnline)
    }
    this.update()
  }

  private readonly handleOnline = () => {
    this.offline = false
    this.unsubscribeOnline?.()
    this.unsubscribeOnline = undefined
    if (this.retryRequest) this.sendRetry()
    else this.sendNow()
    this.update()
  }

  /** The one place a request leaves. */
  private send(built: Built) {
    if (this.inFlight || this.disposed) return

    const controller = new AbortController()
    const attempt = { built, controller }
    this.inFlight = attempt
    this.options.record?.markUnsettled(built.request.id, built.request.baseRevision)

    const timeout = setTimeout(() => {
      controller.abort()
      this.answer(attempt, { kind: 'retry' })
    }, REQUEST_TIMEOUT_MS)

    this.update()

    let pending: Promise<SaveOutcome>
    try {
      pending = this.options.transport.send(built.request, { signal: controller.signal })
    } catch {
      // A transport that throws before it returns a promise sent nothing: no answer.
      pending = Promise.resolve({ kind: 'retry' })
    }

    void pending
      .catch((): SaveOutcome => ({ kind: 'retry' }))
      .then((outcome) => {
        clearTimeout(timeout)
        this.answer(attempt, outcome)
      })
  }

  private answer(attempt: { built: Built; controller: AbortController }, outcome: SaveOutcome) {
    // An answer to an attempt that timed out is too late: its retry is the same request.
    if (this.inFlight !== attempt) return
    this.inFlight = null
    this.answerIdleWaiters()
    const { request, bodyJson } = attempt.built

    if (outcome.kind === 'saved') {
      this.attempts = 0
      this.lastTrouble = null
      this.currentRevision = outcome.revision
      this.confirmed = applyChanges(this.confirmed, request.changes)
      if (bodyJson !== undefined) this.confirmedBodyJson = bodyJson
      this.options.record?.settle(request.id, outcome.revision)
      this.options.onSaved?.({
        id: outcome.id,
        revision: outcome.revision,
        created: outcome.created,
        savedAt: outcome.savedAt,
        confirmed: this.confirmed,
      })
      // A flush waiting on this answer sends what changed meanwhile now; otherwise at its due time.
      if (this.waiters.length > 0) this.sendNow()
      else if (this.dirty && !this.stop && !this.offline) this.armSendTimer()
      this.update()
      return
    }

    if (outcome.kind === 'retry') {
      this.lastTrouble = 'failed'
      this.retryRequest = attempt.built
      this.attempts += 1
      this.scheduleRetry()
      this.update()
      return
    }

    // Refused: nothing of it was applied, so its changes are unsaved again.
    this.options.record?.settle(request.id)
    this.dirty = true
    this.firstDirtyAt ??= Date.now()
    clearTimeout(this.sendTimer)
    this.sendTimer = undefined
    this.stop =
      outcome.reason === 'conflict'
        ? { reason: 'conflict', conflict: outcome.conflict }
        : { reason: outcome.reason }
    this.update()
  }

  private scheduleRetry() {
    this.clearRetryTimer()
    if (this.disposed || this.paused || this.options.manual) return
    const base = Math.min(RETRY_BASE_MS * 2 ** (this.attempts - 1), RETRY_MAX_MS)
    const jitter = 1 + (this.options.env.random() * 2 - 1) * RETRY_JITTER
    this.retryTimer = setTimeout(() => {
      this.retryTimer = undefined
      this.sendRetry()
    }, base * jitter)
  }
}
