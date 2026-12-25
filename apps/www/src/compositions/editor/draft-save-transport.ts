/**
 * The draft save queue's link to the API: one `draft.save` call per attempt, its answer or its
 * failure turned into what the queue does next. Also the browser's defaults for a queue: its
 * environment and its limits.
 */
import type { AppRouter } from '@hux/trpc'
import { KEEPALIVE_MAX_BYTES, KeepaliveBudgetError } from '@hux/trpc/react'
import { type TRPCClient, TRPCClientError } from '@trpc/client'

import { ulid } from 'ulid'

import type {
  DraftSaveQueueOptions,
  DraftSaveRefusal,
  QueueEnv,
  SaveOutcome,
  SaveTransport,
} from './draft-save-queue'
import { DRAFT_SAVE_BODY_LIMITS } from './saved-body'

/** Every reason the server refuses a save with, as a set the answer is checked against. */
const REFUSALS: Readonly<Record<DraftSaveRefusal, true>> = {
  'draft-body-invalid': true,
  'draft-body-too-deep': true,
  'draft-image-not-usable': true,
  'draft-limit-reached': true,
  'draft-not-found': true,
  'draft-published': true,
  'draft-space-not-found': true,
  'draft-too-large': true,
  'input-too-deep': true,
  'request-too-large': true,
}

function isRefusal(reason: unknown): reason is DraftSaveRefusal {
  return typeof reason === 'string' && Object.hasOwn(REFUSALS, reason)
}

/** Statuses below 500 that say nothing about the request: the same request may go again. */
const RETRIED_STATUSES = new Set([408, 429, 499])

export type SaveFailure =
  | Extract<SaveOutcome, { kind: 'retry' | 'refused' }>
  /** The keepalive budget was full and nothing was sent: send it again without keepalive */
  | { kind: 'without-keepalive' }

/**
 * What a failed `draft.save` call means for the queue.
 *
 * | Failure | Means |
 * | --- | --- |
 * | anything that is not a `TRPCClientError`, or one with no `data` (the network, an abort, a proxy's page) | retry |
 * | `httpStatus` 500 and over, 408, 429, 499 | retry |
 * | its cause is `KeepaliveBudgetError` | send again without keepalive |
 * | `UNAUTHORIZED` | stop: `signed-out` |
 * | a reason the server refuses a save with | stop with it |
 * | any other answer, such as invalid input | stop: `bad-input` |
 */
export function classifySaveFailure(error: unknown): SaveFailure {
  if (!(error instanceof TRPCClientError)) return { kind: 'retry' }
  if (error.cause instanceof KeepaliveBudgetError) return { kind: 'without-keepalive' }

  const data: unknown = error.data
  if (typeof data !== 'object' || data === null || !('httpStatus' in data)) return { kind: 'retry' }
  const { httpStatus } = data
  if (typeof httpStatus !== 'number') return { kind: 'retry' }
  if (httpStatus >= 500 || RETRIED_STATUSES.has(httpStatus)) return { kind: 'retry' }

  if ('code' in data && data.code === 'UNAUTHORIZED')
    return { kind: 'refused', reason: 'signed-out' }
  if ('reason' in data && isRefusal(data.reason)) return { kind: 'refused', reason: data.reason }
  return { kind: 'refused', reason: 'bad-input' }
}

/**
 * Sends each request with `keepalive`, so one in flight when the tab closes still completes. A
 * request over the keepalive budget, which was not sent, goes at once as an ordinary request: the
 * same request, never two at a time.
 */
export function createDraftSaveTransport(client: TRPCClient<AppRouter>): SaveTransport {
  async function attempt(
    request: Parameters<SaveTransport['send']>[0],
    signal: AbortSignal,
    keepalive: boolean,
  ): Promise<SaveOutcome> {
    try {
      const answer = await client.draft.save.mutate(request, { signal, context: { keepalive } })
      if (answer.status === 'conflict') {
        return { kind: 'refused', reason: 'conflict', conflict: answer.draft }
      }
      return {
        kind: 'saved',
        id: answer.id,
        revision: answer.revision,
        savedAt: answer.savedAt,
        // The server does not say whether it created the row: a first save reports created, and
        // so does a repeat of one whose first attempt had already landed.
        created: request.baseRevision === 0,
      }
    } catch (error) {
      const failure = classifySaveFailure(error)
      if (failure.kind !== 'without-keepalive') return failure
      return keepalive ? attempt(request, signal, false) : { kind: 'retry' }
    }
  }

  return { send: (request, { signal }) => attempt(request, signal, true) }
}

/** The browser as the queue sees it. */
export function browserQueueEnv(): QueueEnv {
  return {
    isOnline: () => typeof navigator === 'undefined' || navigator.onLine !== false,
    onOnline(listener) {
      window.addEventListener('online', listener)
      return () => window.removeEventListener('online', listener)
    },
    random: Math.random,
    newSaveId: () => ulid(),
  }
}

/** The limits every queue in the app runs with: the server's body limits and the page's budget. */
export const DRAFT_SAVE_LIMITS: Pick<DraftSaveQueueOptions, 'bodyLimits' | 'keepaliveMaxBytes'> = {
  bodyLimits: DRAFT_SAVE_BODY_LIMITS,
  keepaliveMaxBytes: KEEPALIVE_MAX_BYTES,
}
