import { type ImageType, MAX_UPLOAD_BYTES, SNIFF_BYTES, sniffImageType } from '@hux/content'
import { getLogger } from '@hux/logger'

import { type Preview, createPreview } from '@/components/images/previews'

import { type DraftWait, FAILURE_OUTCOMES, type UploadFailure, waitOutcome } from './outcomes'
import { type SlotRequest, type UploadQueue, tabUploadQueue } from './queue'

// ---------------------------------------------------------------------------------------------
// What the session needs from outside. Each is injected, so the machine runs in a test with fake
// timers, a fake network, and a fake draft.

/** An upload the server has opened: where to send the bytes, and for how long */
export interface OpenedUpload {
  readonly id: string
  /** The signed address. A secret: it never leaves the session's own variables. */
  readonly uploadUrl: string
  readonly headers: Readonly<Record<string, string>>
  /**
   * How long the address lives from when the server signed it. A duration, never a time: the
   * browser's clock and the server's may disagree by minutes.
   */
  readonly lifetimeMs: number
}

/** An opened upload, with its end on the session's own clock */
export interface PendingUpload extends OpenedUpload {
  /**
   * When the address ends, by the session's clock: the moment `createUpload` was sent plus the
   * lifetime. Counted from the send, the time the answer took is spent, never gained.
   */
  readonly expiresAt: number
}

/** A confirmed image, as `asset.confirm` answers it */
export interface ConfirmedImage {
  readonly id: string
  readonly url: string
  readonly width: number
  readonly height: number
}

/**
 * How a call failed, as the transport reports it. `refused` carries the server's reason, or the
 * HTTP status of a refused PUT. Nothing here holds the address or a message from the call.
 */
export type CallFailure =
  | { readonly kind: 'refused'; readonly reason: string | null; readonly status: number }
  | { readonly kind: 'network' }
  | { readonly kind: 'timeout' }
  | { readonly kind: 'stalled' }
  | { readonly kind: 'server' }

/** The one error the transport throws. Its message is fixed. */
export class UploadCallError extends Error {
  readonly failure: CallFailure

  constructor(failure: CallFailure) {
    super(`Upload call failed: ${failure.kind}`)
    this.name = 'UploadCallError'
    this.failure = failure
  }
}

export interface UploadTransport {
  createUpload(
    input: { draftId: string; contentType: ImageType; byteSize: number },
    signal: AbortSignal,
  ): Promise<OpenedUpload>
  put(
    pending: PendingUpload,
    file: Blob,
    options: { signal: AbortSignal; onProgress: (sent: number, total: number) => void },
  ): Promise<void>
  confirm(id: string, signal: AbortSignal): Promise<ConfirmedImage>
}

/** The draft an upload belongs to. #71's save queue provides it. */
export interface DraftGate {
  /** The stored draft's id, or `null` before the first save */
  readonly draftId: string | null
  /** Why the draft is not stored yet. Read only while `draftId` is null. */
  readonly wait: DraftWait
  /** Asks for the first save, or for it again after it stopped */
  ensureStored(): void
  /** May call `listener` during the call itself; the session copes either way. */
  subscribe(listener: () => void): () => void
}

export interface Network {
  online(): boolean
  subscribe(listener: () => void): () => void
}

export interface UploadSessionOptions {
  transport: UploadTransport
  draft: DraftGate
  network?: Network
  queue?: UploadQueue
  /**
   * Called once when an upload becomes ready, so the session's owner marks the body changed. It
   * runs after the image is ready and cannot change that: if it throws, the error is logged and the
   * image stays ready.
   */
  onReady?: (uploadId: string, image: ConfirmedImage) => void
  now?: () => number
  random?: () => number
}

// ---------------------------------------------------------------------------------------------
// The timings. See docs/internal/uploads.md, "The editor's uploads".

/** `createUpload` calls one automatic run may make, retries and new addresses together */
export const CREATE_UPLOAD_BUDGET = 3
/** Waits before the second and third `createUpload` */
export const CREATE_UPLOAD_DELAYS_MS = [1_000, 3_000] as const
export const CREATE_UPLOAD_TIMEOUT_MS = 15_000
/** A PUT is not started on an address with less time left than this */
export const MIN_ADDRESS_LEFT_MS = 15_000
/** PUTs one automatic run may make */
export const PUT_BUDGET = 3
export const PUT_DELAYS_MS = [1_000, 3_000] as const
export const CONFIRM_TIMEOUT_MS = 70_000
/** Waits between confirms that answer busy or fail on the way; the last repeats */
export const CONFIRM_DELAYS_MS = [2_000, 4_000, 8_000, 16_000, 30_000] as const
/** Each wait is moved by up to this fraction either way, so tabs do not retry in step */
export const CONFIRM_JITTER = 0.2
/** Online time a run keeps confirming before it gives up */
export const CONFIRM_WINDOW_MS = 180_000

/**
 * What happens after each answer of `asset.confirm`:
 * - `automatic`: the run handles it itself (asks again later, or sends the bytes again);
 * - `confirm-again`: the run stops, and Retry confirms the same upload, still pending;
 * - `new-upload`: the server is done with this upload (refused and stored, expired, or gone), so
 *   Retry opens a new one, which counts toward the day's uploads;
 * - `none`: the image itself is refused, and Retry is not offered.
 * `server` is any refusal the session does not know: a new upload, since nothing says the old one
 * can still succeed.
 */
export const CONFIRM_RETRY = {
  'asset-not-an-image': 'none',
  'asset-type-mismatch': 'none',
  'asset-too-large': 'none',
  'asset-too-many-pixels': 'none',
  'asset-too-wide-or-tall': 'none',
  'asset-too-many-frames': 'none',
  'asset-animation-too-large': 'none',
  'asset-processing-timeout': 'new-upload',
  'asset-upload-expired': 'new-upload',
  'asset-not-found': 'new-upload',
  'asset-busy': 'automatic',
  'asset-upload-missing': 'automatic',
  'storage-unavailable': 'confirm-again',
  'signed-out': 'confirm-again',
  server: 'new-upload',
} as const satisfies Record<string, 'automatic' | 'confirm-again' | 'new-upload' | 'none'>

type ConfirmAnswer = keyof typeof CONFIRM_RETRY

const own = (table: object, key: string) => Object.prototype.hasOwnProperty.call(table, key)

/** Which row of `CONFIRM_RETRY` a refused confirm is */
function confirmAnswerOf(failure: CallFailure & { kind: 'refused' }): ConfirmAnswer {
  if (failure.status === 401) return 'signed-out'
  const reason = failure.reason
  if (reason !== null && own(CONFIRM_RETRY, reason)) return reason as ConfirmAnswer
  return 'server'
}

// ---------------------------------------------------------------------------------------------
// What the image shows

export type UploadState =
  | { readonly phase: 'checking'; readonly preview: string | null }
  | {
      readonly phase: 'waiting-for-draft'
      readonly preview: string | null
      readonly wait: DraftWait
      readonly message: string
    }
  | { readonly phase: 'queued'; readonly preview: string | null }
  | { readonly phase: 'uploading'; readonly preview: string | null; readonly progress: number }
  | { readonly phase: 'processing'; readonly preview: string | null }
  | {
      readonly phase: 'ready'
      readonly preview: string | null
      readonly assetId: string
      readonly src: string
      readonly width: number
      readonly height: number
    }
  | {
      readonly phase: 'failed'
      readonly preview: string | null
      readonly reason: UploadFailure
      readonly message: string
      readonly retryable: boolean
    }
  | { readonly phase: 'canceled' }

export type UploadPhase = UploadState['phase']

export interface UploadActions {
  readonly retry: boolean
  readonly remove: boolean
}

/** The buttons an image in `state` offers. Remove is always there; Retry only where it can help. */
export function uploadActions(state: UploadState): UploadActions {
  switch (state.phase) {
    case 'waiting-for-draft':
      return { retry: waitOutcome(state.wait).retry, remove: true }
    case 'failed':
      return { retry: state.retryable, remove: true }
    case 'canceled':
      return { retry: true, remove: true }
    default:
      return { retry: false, remove: true }
  }
}

export interface UploadSession {
  /** Starts an upload of `file` and returns its id, which the body node keeps for the session */
  add(file: File): string
  state(uploadId: string): UploadState | undefined
  /** Starts a new automatic run, reusing the open upload while its address has time left */
  retry(uploadId: string): void
  /**
   * Nothing shows the upload any more. One in flight, waiting, or failed with a Retry stops, frees
   * its slot and stays, canceled, for an undo. A ready one, or one refused for good, keeps its state
   * and only releases its preview.
   */
  cancel(uploadId: string): void
  /** The ready image has drawn, or failed to: the preview is no longer needed */
  imageLoaded(uploadId: string): void
  subscribe(listener: () => void): () => void
  /** Stops every upload, frees every slot, releases every preview. The session is done. */
  dispose(): void
}

// ---------------------------------------------------------------------------------------------

/** Ends a run: a failure the image shows. Never leaves the session. */
class Stop extends Error {
  constructor(readonly reason: UploadFailure) {
    super(`Upload stopped: ${reason}`)
    this.name = 'Stop'
  }
}

/** Ends a run: canceled or disposed. Never leaves the session. */
class Aborted extends Error {
  constructor() {
    super('Upload aborted')
    this.name = 'Aborted'
  }
}

interface Run {
  readonly controller: AbortController
  readonly signal: AbortSignal
  creates: number
  puts: number
  slot: SlotRequest | null
}

interface UploadRecord {
  readonly id: string
  /** Dropped once the image is ready: it is never sent again */
  file: File | null
  type: ImageType | null
  preview: Preview | null
  state: UploadState
  pending: PendingUpload | null
  /** The bytes reached the address of `pending` */
  sent: boolean
  run: Run | null
}

let sequence = 0

/** A per-load id: a node with an id from another tab or another load resolves to nothing here */
function newUploadId() {
  const random =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : Math.random().toString(36).slice(2)
  sequence += 1
  return `up-${random}-${sequence}`
}

/** The file of a record that is not ready. A ready record has dropped it and never runs again. */
function fileOf(record: UploadRecord): File {
  if (!record.file) throw new Stop('server')
  return record.file
}

function failureOf(error: unknown): CallFailure {
  return error instanceof UploadCallError ? error.failure : { kind: 'server' }
}

const TRANSIENT = new Set<CallFailure['kind']>(['network', 'timeout', 'stalled', 'server'])

/** The failure a refusal of `createUpload` or `confirm` shows */
function refusalOf(failure: CallFailure): UploadFailure {
  if (failure.kind !== 'refused') return 'server'
  if (failure.status === 401) return 'signed-out'
  const reason = failure.reason
  // A reason is a string off the wire: `constructor` or `__proto__` must not find a row.
  if (reason !== null && own(FAILURE_OUTCOMES, reason)) return reason as UploadFailure
  return 'server'
}

export function createUploadSession(options: UploadSessionOptions): UploadSession {
  const { transport, draft } = options
  const network: Network = options.network ?? browserNetwork()
  const queue = options.queue ?? tabUploadQueue()
  const now = options.now ?? Date.now
  const random = options.random ?? Math.random

  const records = new Map<string, UploadRecord>()
  const listeners = new Set<() => void>()
  let disposed = false

  // Offline time, so the confirm window counts only time online.
  let offlineTotal = 0
  let offlineSince: number | null = network.online() ? null : now()
  const offlineSoFar = () => offlineTotal + (offlineSince === null ? 0 : now() - offlineSince)
  const stopWatchingNetwork = network.subscribe(() => {
    if (network.online() && offlineSince !== null) {
      offlineTotal += now() - offlineSince
      offlineSince = null
    } else if (!network.online() && offlineSince === null) {
      offlineSince = now()
    }
  })

  const notify = () => {
    for (const listener of [...listeners]) listener()
  }

  const set = (record: UploadRecord, state: UploadState) => {
    record.state = state
    notify()
  }

  const previewUrl = (record: UploadRecord) => record.preview?.url ?? null

  // -- waiting, each one ending early on abort ------------------------------------------------

  const abortable = <T>(run: Run, promise: Promise<T>) =>
    new Promise<T>((resolve, reject) => {
      if (run.signal.aborted) return reject(new Aborted())
      const onAbort = () => reject(new Aborted())
      run.signal.addEventListener('abort', onAbort, { once: true })
      promise.then(
        (value) => {
          run.signal.removeEventListener('abort', onAbort)
          resolve(value)
        },
        (error: unknown) => {
          run.signal.removeEventListener('abort', onAbort)
          reject(error instanceof Error ? error : new UploadCallError({ kind: 'server' }))
        },
      )
    })

  const untilOnline = (run: Run) =>
    abortable(
      run,
      new Promise<void>((resolve) => {
        if (network.online()) return resolve()
        const stop = network.subscribe(() => {
          if (!network.online()) return
          stop()
          resolve()
        })
        run.signal.addEventListener('abort', stop, { once: true })
      }),
    )

  /** Waits `ms` of online time: going offline pauses the wait */
  const sleep = async (run: Run, ms: number) => {
    let left = ms
    while (left > 0) {
      await untilOnline(run)
      const started = now()
      const finished = await abortable(
        run,
        new Promise<boolean>((resolve) => {
          const timer = setTimeout(() => {
            stop()
            resolve(true)
          }, left)
          const stop = network.subscribe(() => {
            if (network.online()) return
            clearTimeout(timer)
            stop()
            resolve(false)
          })
          run.signal.addEventListener(
            'abort',
            () => {
              clearTimeout(timer)
              stop()
            },
            { once: true },
          )
        }),
      )
      if (finished) return
      left -= Math.max(0, now() - started)
    }
  }

  /** One call with its own time limit, ended early by the run's abort */
  const call = async <T>(run: Run, limitMs: number, send: (signal: AbortSignal) => Promise<T>) => {
    await untilOnline(run)
    const controller = new AbortController()
    const onAbort = () => controller.abort()
    run.signal.addEventListener('abort', onAbort, { once: true })
    const timer = setTimeout(() => controller.abort(), limitMs)
    try {
      // The limit ends the wait even if the transport ignores its signal.
      const limited = new Promise<never>((_, reject) => {
        controller.signal.addEventListener(
          'abort',
          () => reject(new UploadCallError({ kind: 'timeout' })),
          { once: true },
        )
      })
      return await abortable(run, Promise.race([send(controller.signal), limited]))
    } catch (error) {
      if (error instanceof Aborted) throw error
      if (controller.signal.aborted) throw new UploadCallError({ kind: 'timeout' })
      throw error
    } finally {
      clearTimeout(timer)
      run.signal.removeEventListener('abort', onAbort)
    }
  }

  // -- the steps -----------------------------------------------------------------------------

  const check = async (record: UploadRecord) => {
    if (record.type) return record.type
    const file = fileOf(record)
    if (file.size > MAX_UPLOAD_BYTES) throw new Stop('too-large')
    const head = new Uint8Array(await file.slice(0, SNIFF_BYTES).arrayBuffer())
    const type = sniffImageType(head)
    if (!type) throw new Stop('not-an-image')
    record.type = type
    return type
  }

  const waitForDraft = (record: UploadRecord, run: Run) =>
    abortable(
      run,
      new Promise<string>((resolve) => {
        // The gate may call `look` during `subscribe`, before `stop` is known.
        let stop: (() => void) | null = null
        let found = false
        const look = () => {
          if (found) return
          if (draft.draftId !== null) {
            found = true
            stop?.()
            resolve(draft.draftId)
            return
          }
          const wait = draft.wait
          set(record, {
            phase: 'waiting-for-draft',
            preview: previewUrl(record),
            wait,
            message: waitOutcome(wait).message,
          })
        }
        const unsubscribe = draft.subscribe(look)
        stop = unsubscribe
        if (found) {
          unsubscribe()
          return
        }
        run.signal.addEventListener('abort', unsubscribe, { once: true })
        if (draft.draftId === null) draft.ensureStored()
        look()
      }),
    )

  /** A fresh address, within the run's budget of `createUpload` calls */
  const open = async (record: UploadRecord, run: Run, draftId: string, type: ImageType) => {
    for (;;) {
      if (run.creates >= CREATE_UPLOAD_BUDGET) throw new Stop('network')
      const delay = CREATE_UPLOAD_DELAYS_MS[run.creates - 1]
      if (delay !== undefined) await sleep(run, delay)
      run.creates += 1
      try {
        const byteSize = fileOf(record).size
        const sentAt = now()
        const opened = await call(run, CREATE_UPLOAD_TIMEOUT_MS, (signal) =>
          transport.createUpload({ draftId, contentType: type, byteSize }, signal),
        )
        const pending: PendingUpload = { ...opened, expiresAt: sentAt + opened.lifetimeMs }
        record.pending = pending
        record.sent = false
        if (pending.expiresAt - now() >= MIN_ADDRESS_LEFT_MS) return pending
        // Answered too late to use: counts against the budget like a failure.
      } catch (error) {
        if (error instanceof Aborted) throw error
        const failure = failureOf(error)
        if (!TRANSIENT.has(failure.kind)) throw new Stop(refusalOf(failure))
      }
    }
  }

  const send = async (record: UploadRecord, run: Run, draftId: string, type: ImageType) => {
    for (;;) {
      let pending = record.pending
      if (!pending || pending.expiresAt - now() < MIN_ADDRESS_LEFT_MS) {
        pending = await open(record, run, draftId, type)
      }
      if (run.puts >= PUT_BUDGET) throw new Stop('network')
      const delay = PUT_DELAYS_MS[run.puts - 1]
      if (delay !== undefined) await sleep(run, delay)
      if (pending.expiresAt - now() < MIN_ADDRESS_LEFT_MS) continue
      run.puts += 1
      set(record, { phase: 'uploading', preview: previewUrl(record), progress: 0 })
      try {
        await untilOnline(run)
        await abortable(
          run,
          transport.put(pending, fileOf(record), {
            signal: run.signal,
            onProgress: (sentBytes, total) => {
              if (record.state.phase !== 'uploading' || total <= 0) return
              set(record, {
                phase: 'uploading',
                preview: previewUrl(record),
                progress: Math.min(1, sentBytes / total),
              })
            },
          }),
        )
        record.sent = true
        return
      } catch (error) {
        if (error instanceof Aborted) throw error
        const failure = failureOf(error)
        // A refused PUT is an address that expired or no longer matches: open a new one.
        if (failure.kind === 'refused' && failure.status === 403) {
          record.pending = null
          continue
        }
        if (!TRANSIENT.has(failure.kind)) throw new Stop('server')
      }
    }
  }

  /** Confirms until ready, a refusal, or the window ends. `false`: the bytes must go again. */
  const confirm = async (record: UploadRecord, run: Run, pending: PendingUpload) => {
    set(record, { phase: 'processing', preview: previewUrl(record) })
    const started = now()
    const offlineAtStart = offlineSoFar()
    const spent = () => now() - started - (offlineSoFar() - offlineAtStart)
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await call(run, CONFIRM_TIMEOUT_MS, (signal) =>
          transport.confirm(pending.id, signal),
        )
      } catch (error) {
        if (error instanceof Aborted) throw error
        const failure = failureOf(error)
        if (failure.kind === 'refused') {
          const answer = confirmAnswerOf(failure)
          if (answer === 'asset-upload-missing') return null
          const next = CONFIRM_RETRY[answer]
          if (next === 'new-upload') {
            // The server is done with this upload: Retry must not confirm it again.
            record.pending = null
            record.sent = false
          }
          if (next !== 'automatic') throw new Stop(refusalOf(failure))
        }
        if (spent() >= CONFIRM_WINDOW_MS) throw new Stop('confirm-timeout')
        const base = CONFIRM_DELAYS_MS[Math.min(attempt, CONFIRM_DELAYS_MS.length - 1)] ?? 30_000
        const jitter = 1 + CONFIRM_JITTER * (random() * 2 - 1)
        await sleep(run, Math.min(base * jitter, Math.max(0, CONFIRM_WINDOW_MS - spent())))
      }
    }
  }

  const start = (record: UploadRecord) => {
    const controller = new AbortController()
    const run: Run = {
      controller,
      signal: controller.signal,
      creates: 0,
      puts: 0,
      slot: null,
    }
    record.run = run
    record.preview ??= createPreview(fileOf(record))
    set(record, { phase: 'checking', preview: previewUrl(record) })

    const go = async () => {
      try {
        const type = await abortable(run, check(record))
        const draftId = await waitForDraft(record, run)
        set(record, { phase: 'queued', preview: previewUrl(record) })
        run.slot = queue.request()
        await abortable(run, run.slot.granted)
        for (;;) {
          if (!record.sent || !record.pending) await send(record, run, draftId, type)
          const pending = record.pending
          if (!pending) continue
          const image = await confirm(record, run, pending)
          if (!image) {
            record.sent = false
            continue
          }
          run.slot?.cancel()
          run.slot = null
          if (record.run === run) record.run = null
          // Never sent again: let the file and the signed address go.
          record.file = null
          record.pending = null
          record.sent = false
          set(record, {
            phase: 'ready',
            preview: previewUrl(record),
            assetId: image.id,
            src: image.url,
            width: image.width,
            height: image.height,
          })
          tellReady(record.id, image)
          return
        }
      } catch (error) {
        if (error instanceof Aborted) return
        // Done before the state is told, so a listener's Retry finds the run over and its slot free.
        run.slot?.cancel()
        run.slot = null
        if (record.run === run) record.run = null
        const reason = error instanceof Stop ? error.reason : 'server'
        const outcome = FAILURE_OUTCOMES[reason]
        set(record, {
          phase: 'failed',
          preview: previewUrl(record),
          reason,
          message: outcome.message,
          retryable: outcome.retryable,
        })
      } finally {
        run.slot?.cancel()
        run.slot = null
        if (record.run === run) record.run = null
      }
    }
    void go()
  }

  /** Tells the owner, where its failure cannot reach the upload's state */
  const tellReady = (uploadId: string, image: ConfirmedImage) => {
    try {
      options.onReady?.(uploadId, image)
    } catch (error) {
      getLogger().error('An upload is ready, but its onReady callback threw', error, { uploadId })
    }
  }

  const stopRun = (record: UploadRecord) => {
    const run = record.run
    if (!run) return
    record.run = null
    run.slot?.cancel()
    run.slot = null
    run.controller.abort()
  }

  const releasePreview = (record: UploadRecord) => {
    record.preview?.release()
    record.preview = null
  }

  return {
    add(file) {
      if (disposed) throw new Error('The upload session is disposed.')
      const record: UploadRecord = {
        id: newUploadId(),
        file,
        type: null,
        preview: null,
        state: { phase: 'checking', preview: null },
        pending: null,
        sent: false,
        run: null,
      }
      records.set(record.id, record)
      start(record)
      return record.id
    },
    state(uploadId) {
      return records.get(uploadId)?.state
    },
    retry(uploadId) {
      const record = records.get(uploadId)
      if (!record || disposed) return
      const state = record.state
      if (state.phase === 'waiting-for-draft') {
        draft.ensureStored()
        return
      }
      if (record.run) return
      if (state.phase === 'canceled' || (state.phase === 'failed' && state.retryable)) {
        start(record)
      }
    },
    cancel(uploadId) {
      const record = records.get(uploadId)
      if (!record) return
      const state = record.state
      if (state.phase === 'canceled') return
      if (state.phase === 'ready' || (state.phase === 'failed' && !state.retryable)) {
        // Nothing runs to stop. A ready image keeps its asset, and a refused file stays refused:
        // an undo brings back its failure, never a Retry of the same file. Only the preview goes.
        if (!record.preview) return
        releasePreview(record)
        set(record, { ...state, preview: null })
        return
      }
      stopRun(record)
      releasePreview(record)
      set(record, { phase: 'canceled' })
    },
    imageLoaded(uploadId) {
      const record = records.get(uploadId)
      if (record?.state.phase !== 'ready' || !record.preview) return
      releasePreview(record)
      set(record, { ...record.state, preview: null })
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    dispose() {
      if (disposed) return
      disposed = true
      for (const record of records.values()) {
        stopRun(record)
        releasePreview(record)
      }
      listeners.clear()
      stopWatchingNetwork()
    },
  }
}

/** The browser's own online flag and events */
export function browserNetwork(): Network {
  return {
    online: () => (typeof navigator === 'undefined' ? true : navigator.onLine),
    subscribe(listener) {
      window.addEventListener('online', listener)
      window.addEventListener('offline', listener)
      return () => {
        window.removeEventListener('online', listener)
        window.removeEventListener('offline', listener)
      }
    },
  }
}
