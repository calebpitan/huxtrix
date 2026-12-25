import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { StorageRequestError } from './errors'
import { RETRY_POLICIES, type Sent, send } from './send'

const build = () =>
  Promise.resolve({ url: 'http://storage.test/bucket/key', method: 'GET', headers: new Headers() })
const ok = () => new Response('body', { status: 200 })
const status = (code: number) => () => new Response(null, { status: code })
const refused = () => {
  throw Object.assign(new TypeError('fetch failed'), {
    cause: Object.assign(new Error('connect ECONNREFUSED'), {
      code: 'ECONNREFUSED',
      reason: 'certificate has expired',
    }),
  })
}

/** A fetch that answers each attempt in turn, and never answers once `answers` runs out. */
function scripted(answers: (() => Response)[]) {
  const signals: AbortSignal[] = []
  const fetch = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
    const signal = init?.signal ?? undefined
    if (signal) signals.push(signal)
    const answer = answers.shift()
    if (answer) {
      try {
        return Promise.resolve(answer())
      } catch (error) {
        return Promise.reject(error instanceof Error ? error : new Error(String(error)))
      }
    }
    return new Promise<Response>((_resolve, reject) => {
      signal?.addEventListener('abort', () => {
        reject(new DOMException('aborted', 'AbortError'))
      })
    })
  })
  return { fetch: fetch as unknown as typeof globalThis.fetch, calls: fetch, signals }
}

/** Runs `send` to completion on fake timers, and reports how long it took on the fake clock. */
async function timed(run: () => Promise<Sent>) {
  const started = Date.now()
  const settled = run().then(
    (value) => {
      // A returned attempt keeps its timeout running until it is released.
      value.release()
      return { value, error: undefined }
    },
    (error: unknown) => ({ value: undefined, error }),
  )
  await vi.runAllTimersAsync()
  return { ...(await settled), elapsed: Date.now() - started }
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('send', () => {
  test('returns the first answer that is not retryable', async () => {
    const { fetch, calls } = scripted([status(404)])
    const sent = await send('head', build, { fetch, random: () => 0.5 })
    sent.release()

    expect(sent.response.status).toBe(404)
    expect(calls).toHaveBeenCalledTimes(1)
  })

  test.each([500, 503, 429])('retries a %i after the policy delay', async (code) => {
    const { fetch, calls } = scripted([status(code), status(code), ok])
    const run = await timed(() => send('head', build, { fetch, random: () => 0.5 }))

    expect(run.value?.response.status).toBe(200)
    expect(calls).toHaveBeenCalledTimes(3)
    // random() = 0.5 is no jitter: 200 ms, then 600 ms.
    expect(run.elapsed).toBe(800)
  })

  test('returns the last retryable answer once the retries are spent', async () => {
    const { fetch, calls } = scripted([status(503), status(502)])
    const run = await timed(() => send('read', build, { fetch, random: () => 0.5 }))

    expect(run.value?.response.status).toBe(502)
    expect(calls).toHaveBeenCalledTimes(1 + RETRY_POLICIES.read.retries)
  })

  test('moves each delay by up to 20% either way', async () => {
    const low = scripted([status(503), ok])
    const lowRun = await timed(() => send('write', build, { fetch: low.fetch, random: () => 0 }))
    const high = scripted([status(503), ok])
    const highRun = await timed(() =>
      send('write', build, { fetch: high.fetch, random: () => 0.999999 }),
    )

    expect(lowRun.elapsed).toBe(320)
    expect(highRun.elapsed).toBe(480)
  })

  test('times out a hung attempt, retries it, then fails as a timeout', async () => {
    const { fetch, calls, signals } = scripted([])
    const run = await timed(() => send('head', build, { fetch, random: () => 0.5 }))

    expect(run.error).toBeInstanceOf(StorageRequestError)
    expect(run.error).toMatchObject({ operation: 'head', kind: 'timeout' })
    expect(calls).toHaveBeenCalledTimes(3)
    expect(signals.every((signal) => signal.aborted)).toBe(true)
    // Three 3 s attempts and the 200 ms and 600 ms waits between them.
    expect(run.elapsed).toBe(3 * 3_000 + 800)
  })

  test('fails a network error with its code only, never its reason or message', async () => {
    const { fetch, calls } = scripted([refused, refused, refused])
    const run = await timed(() => send('delete', build, { fetch, random: () => 0.5 }))

    expect(calls).toHaveBeenCalledTimes(3)
    expect(run.error).toMatchObject({ kind: 'network', code: 'ECONNREFUSED' })
    expect(run.error).not.toHaveProperty('cause')
    expect(run.error).not.toHaveProperty('reason')
    expect((run.error as Error).message).toBe('Storage delete failed: network')
  })

  test('stops at the caller deadline, between attempts or during one', async () => {
    const controller = new AbortController()
    setTimeout(() => {
      controller.abort()
    }, 1_000)
    const deadline = controller.signal
    const { fetch, calls } = scripted([status(503)])
    const run = await timed(() => send('head', build, { fetch, random: () => 0.5 }, deadline))

    // First attempt 503, a 200 ms wait, then the second attempt hangs until the deadline.
    expect(run.error).toMatchObject({ kind: 'aborted' })
    expect(calls).toHaveBeenCalledTimes(2)
    expect(run.elapsed).toBe(1_000)
  })

  test('does not start when the deadline has passed', async () => {
    const { fetch, calls } = scripted([ok])
    await expect(
      send('head', build, { fetch, random: () => 0.5 }, AbortSignal.abort()),
    ).rejects.toMatchObject({ kind: 'aborted' })
    expect(calls).not.toHaveBeenCalled()
  })

  test('keeps the attempt timeout running until the caller releases it', async () => {
    const { fetch } = scripted([ok])
    const sent = await send('read', build, { fetch, random: () => 0.5 })

    await vi.advanceTimersByTimeAsync(RETRY_POLICIES.read.timeoutMs)
    expect(sent.signal.aborted).toBe(true)

    const { fetch: again } = scripted([ok])
    const released = await send('read', build, { fetch: again, random: () => 0.5 })
    released.release()
    await vi.advanceTimersByTimeAsync(RETRY_POLICIES.read.timeoutMs)
    expect(released.signal.aborted).toBe(false)
  })
})
