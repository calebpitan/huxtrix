import type { ErrorReason } from '@hux/trpc'

import type { DraftStopReason, DraftWait } from './outcomes'
import type { DraftGate } from './session'

// The draft session, as far as uploads read it (`DraftSession` in compositions/editor/draft-store.ts,
// `DraftSaveStatus` in draft-save-queue.ts). Written out here so this module does not reach up into
// the editor; `session-images.ts` passes a `DraftSession` where a `DraftSessionLike` is asked, so a
// new phase or reason there stops that file compiling, and `STOP_BY_REASON` must name it.

/** A save refusal: the server's draft reasons, and the two the request guards answer */
type DraftSaveRefusal = Extract<
  ErrorReason,
  `draft-${string}` | 'input-too-deep' | 'request-too-large'
>

export type DraftSessionStopReason = DraftSaveRefusal | 'conflict' | 'signed-out' | 'bad-input'

export type DraftSessionNotStoredReason = DraftSessionStopReason | 'not-openable' | 'saving-off'

export type DraftSessionSavePhase =
  | 'new'
  | 'saved'
  | 'waiting'
  | 'saving'
  | 'failed'
  | 'offline'
  | 'stopped'

export interface DraftSessionLike {
  getSnapshot(): {
    readonly draftId: string | null
    /** `0` until the server holds the draft */
    readonly revision: number
    readonly save: {
      readonly phase: DraftSessionSavePhase
      readonly reason?: DraftSessionStopReason
    } | null
  }
  subscribe(listener: () => void): () => void
  ensureStored(options?: { signal?: AbortSignal }): Promise<unknown>
}

/** What an image waiting for its draft shows for each phase of the draft's first save */
export const WAIT_BY_PHASE: Readonly<Record<Exclude<DraftSessionSavePhase, 'stopped'>, DraftWait>> =
  {
    new: { kind: 'saving' },
    waiting: { kind: 'saving' },
    saving: { kind: 'saving' },
    saved: { kind: 'saving' },
    failed: { kind: 'retrying' },
    offline: { kind: 'offline' },
  }

/** Which line an image shows for each reason the first save stopped, or was not tried */
export const STOP_BY_REASON: Readonly<Record<DraftSessionNotStoredReason, DraftStopReason>> = {
  'draft-limit-reached': 'draft-limit-reached',
  'signed-out': 'signed-out',
  'draft-too-large': 'draft-too-large',
  'request-too-large': 'draft-too-large',
  'draft-body-invalid': 'draft-body-invalid',
  'draft-body-too-deep': 'draft-body-invalid',
  'input-too-deep': 'draft-body-invalid',
  'bad-input': 'draft-body-invalid',
  'not-openable': 'draft-body-invalid',
  'saving-off': 'failed',
  'draft-image-not-usable': 'failed',
  'draft-not-found': 'failed',
  'draft-published': 'failed',
  'draft-space-not-found': 'failed',
  conflict: 'failed',
}

/**
 * The gate an upload session waits at, over #71's draft session. `ensureStored` asks for the first
 * save; a refusal it rejects with shows as the stop reason until the draft has an id or the author
 * retries.
 */
export function draftGateOf(session: DraftSessionLike): DraftGate {
  let rejected: DraftSessionNotStoredReason | null = null
  const listeners = new Set<() => void>()
  const notify = () => {
    for (const listener of [...listeners]) listener()
  }
  let stopSession: (() => void) | null = null

  return {
    // Stored only once the server answered a save: an id with no revision is not a draft yet.
    get draftId() {
      const { draftId, revision } = session.getSnapshot()
      return revision >= 1 ? draftId : null
    },
    get wait(): DraftWait {
      const save = session.getSnapshot().save
      if (save?.phase === 'stopped' && save.reason) {
        return { kind: 'stopped', reason: STOP_BY_REASON[save.reason] }
      }
      if (rejected) return { kind: 'stopped', reason: STOP_BY_REASON[rejected] }
      return WAIT_BY_PHASE[save && save.phase !== 'stopped' ? save.phase : 'new']
    },
    ensureStored() {
      rejected = null
      session.ensureStored().catch((error: unknown) => {
        const reason = notStoredReasonOf(error)
        if (!reason) return
        rejected = reason
        notify()
      })
    },
    subscribe(listener) {
      listeners.add(listener)
      stopSession ??= session.subscribe(notify)
      return () => {
        listeners.delete(listener)
        if (listeners.size === 0) {
          stopSession?.()
          stopSession = null
        }
      }
    },
  }
}

function notStoredReasonOf(error: unknown): DraftSessionNotStoredReason | null {
  if (typeof error !== 'object' || error === null) return null
  if (!('name' in error) || error.name !== 'DraftNotStoredError') return null
  const reason = 'reason' in error ? error.reason : null
  return typeof reason === 'string' && Object.prototype.hasOwnProperty.call(STOP_BY_REASON, reason)
    ? (reason as DraftSessionNotStoredReason)
    : 'saving-off'
}

/** A gate for a draft the server already holds: it never waits */
export function storedDraftGate(draftId: string): DraftGate {
  return {
    draftId,
    wait: { kind: 'saving' },
    ensureStored: () => undefined,
    subscribe: () => () => undefined,
  }
}
