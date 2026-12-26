import { StorageRequestError } from './errors'
import type { StorageOperation } from './types'

export interface RetryPolicy {
  /** How long one attempt may take, including reading the body */
  timeoutMs: number
  /** Attempts after the first */
  retries: number
  /** The wait before each retry, before jitter */
  delaysMs: readonly number[]
}

/**
 * Chosen per operation, not inherited from a client. Every operation is idempotent: a retried PUT
 * writes the same bytes to the same key, and deleting a missing key succeeds. A caller's
 * `signal` (a confirm's overall deadline) cuts across all of it.
 */
export const RETRY_POLICIES: Record<StorageOperation, RetryPolicy> = {
  head: { timeoutMs: 3_000, retries: 2, delaysMs: [200, 600] },
  delete: { timeoutMs: 3_000, retries: 2, delaysMs: [200, 600] },
  read: { timeoutMs: 10_000, retries: 1, delaysMs: [400] },
  write: { timeoutMs: 10_000, retries: 1, delaysMs: [400] },
}

/** Each delay is moved by up to this fraction either way, so retries from many calls spread out. */
export const RETRY_JITTER = 0.2

export interface SendDependencies {
  fetch: typeof globalThis.fetch
  /** In [0, 1). Tests pass a constant. */
  random: () => number
}

/**
 * A signed request as an address and an init, never a `Request`. Inside a route handler
 * `globalThis.fetch` is the framework's patched fetch, which rebuilds a `Request` input from its
 * body stream: a PUT then leaves with `transfer-encoding: chunked` and no length, and S3 answers
 * 411. An init's body is passed on as it is, so the bytes keep their length.
 */
export interface SignedRequest {
  url: string
  method: string
  headers: Headers
  body?: Uint8Array
}

export interface Sent {
  response: Response
  /** The attempt's signal, still running its timeout: pass it on while the body is read. */
  signal: AbortSignal
  /** Stops the attempt's timer. Call it once the body has been read or discarded. */
  release: () => void
}

function isRetryableStatus(status: number) {
  return status === 429 || status >= 500
}

function errorCode(error: unknown): string | undefined {
  const cause = error instanceof Error && 'cause' in error ? error.cause : undefined
  for (const candidate of [error, cause]) {
    if (typeof candidate === 'object' && candidate !== null && 'code' in candidate) {
      return typeof candidate.code === 'string' ? candidate.code : undefined
    }
  }
  return undefined
}

/** A signal that aborts after `ms` or when `outer` aborts, on the global timers (fakeable). */
function attemptSignal(ms: number, outer: AbortSignal | undefined) {
  const controller = new AbortController()
  const timer = setTimeout(() => {
    controller.abort()
  }, ms)
  const onOuterAbort = () => {
    controller.abort(outer?.reason)
  }
  outer?.addEventListener('abort', onOuterAbort, { once: true })

  return {
    signal: controller.signal,
    timedOut: () => controller.signal.aborted && !outer?.aborted,
    release: () => {
      clearTimeout(timer)
      outer?.removeEventListener('abort', onOuterAbort)
    },
  }
}

function wait(ms: number, signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('aborted'))
      return
    }
    const onAbort = () => {
      clearTimeout(timer)
      reject(new Error('aborted'))
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

/**
 * Sends one storage request with the operation's timeout and retries. A retry happens on a network
 * error, a timeout, a 429, or a 5xx; any other answer is returned to the caller, which decides what
 * a 404 or a 403 means. When the last attempt still gets a retryable status, that response is
 * returned. Fails with `StorageRequestError` on a network error or timeout after the last attempt,
 * or as soon as the caller's signal aborts.
 *
 * @param build Builds and signs a fresh request for each attempt.
 */
export async function send(
  operation: StorageOperation,
  build: () => Promise<SignedRequest>,
  deps: SendDependencies,
  outer?: AbortSignal,
): Promise<Sent> {
  const policy = RETRY_POLICIES[operation]

  for (let attempt = 0; ; attempt += 1) {
    if (outer?.aborted) throw new StorageRequestError(operation, { kind: 'aborted' })
    const last = attempt >= policy.retries
    const current = attemptSignal(policy.timeoutMs, outer)

    try {
      const { url, method, headers, body } = await build()
      const response = await deps.fetch(url, { method, headers, body, signal: current.signal })
      if (last || !isRetryableStatus(response.status)) {
        return { response, signal: current.signal, release: current.release }
      }
      current.release()
      await response.body?.cancel()
    } catch (error) {
      const timedOut = current.timedOut()
      current.release()
      if (outer?.aborted) throw new StorageRequestError(operation, { kind: 'aborted' })
      if (last) {
        throw new StorageRequestError(operation, {
          kind: timedOut ? 'timeout' : 'network',
          code: errorCode(error),
        })
      }
    }

    const base = policy.delaysMs[Math.min(attempt, policy.delaysMs.length - 1)] ?? 0
    const delay = Math.round(base * (1 + (deps.random() * 2 - 1) * RETRY_JITTER))
    try {
      await wait(delay, outer)
    } catch {
      throw new StorageRequestError(operation, { kind: 'aborted' })
    }
  }
}
