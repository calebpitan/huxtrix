// The XHR sender against a fake XMLHttpRequest: progress, abort, the stall limit, the headers.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { STALL_LIMIT_MS, sendPut } from './put'
import { type CallFailure, type Network, type PendingUpload, UploadCallError } from './session'

const SECRET = 'https://uploads.example/u/1?X-Amz-Signature=very-secret'

class FakeRequest extends EventTarget {
  readonly upload = new EventTarget()
  status = 0
  method: string | null = null
  url: string | null = null
  readonly headers: Record<string, string> = {}
  body: unknown = undefined
  aborted = false

  open(method: string, url: string) {
    this.method = method
    this.url = url
  }
  setRequestHeader(name: string, value: string) {
    this.headers[name] = value
  }
  send(body: unknown) {
    this.body = body
  }
  abort() {
    this.aborted = true
  }

  progress(loaded: number, total: number) {
    const event = Object.assign(new Event('progress'), {
      loaded,
      total,
      lengthComputable: true,
    })
    this.upload.dispatchEvent(event)
  }
  answer(status: number) {
    this.status = status
    this.dispatchEvent(new Event('load'))
  }
  fail() {
    this.dispatchEvent(new Event('error'))
  }
}

function fakeNetwork() {
  const listeners = new Set<() => void>()
  let online = true
  return {
    online: () => online,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    set(value: boolean) {
      online = value
      for (const listener of [...listeners]) listener()
    },
    get listeners() {
      return listeners.size
    },
  } satisfies Network & Record<string, unknown>
}

const pending: PendingUpload = {
  id: 'asset-1',
  uploadUrl: SECRET,
  headers: { 'content-type': 'image/png' },
  expiresAt: Date.now() + 300_000,
  lifetimeMs: 300_000,
}

const file = new Blob([new Uint8Array(1_000)], { type: 'image/jpeg' })

function start(options: { signal?: AbortSignal } = {}) {
  const request = new FakeRequest()
  const network = fakeNetwork()
  const onProgress = vi.fn()
  const controller = new AbortController()
  const sent = sendPut(pending, file, {
    signal: options.signal ?? controller.signal,
    onProgress,
    network,
    createRequest: () => request as unknown as XMLHttpRequest,
  })
  const outcome = sent.then(
    () => 'ok' as const,
    (error: unknown) => error,
  )
  return { request, network, onProgress, controller, outcome }
}

const failure = async (outcome: Promise<unknown>): Promise<CallFailure> => {
  const error = await outcome
  expect(error).toBeInstanceOf(UploadCallError)
  expect(String((error as Error).message)).not.toContain('X-Amz-Signature')
  return (error as UploadCallError).failure
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
})

afterEach(() => {
  vi.useRealTimers()
})

describe('sendPut', () => {
  test('PUTs the file to the address with exactly the signed headers', async () => {
    const h = start()
    expect(h.request.method).toBe('PUT')
    expect(h.request.url).toBe(SECRET)
    // The declared type is the one the server signed, not the file's own.
    expect(h.request.headers).toEqual({ 'content-type': 'image/png' })
    expect(h.request.body).toBe(file)
    h.request.answer(200)
    expect(await h.outcome).toBe('ok')
    expect(h.network.listeners).toBe(0)
  })

  test('reports progress', () => {
    const h = start()
    h.request.progress(250, 1_000)
    h.request.progress(1_000, 1_000)
    expect(h.onProgress.mock.calls).toEqual([
      [250, 1_000],
      [1_000, 1_000],
    ])
  })

  test('a 403 is a refusal with its status; a 5xx is the server; an error is the network', async () => {
    const refused = start()
    refused.request.answer(403)
    expect(await failure(refused.outcome)).toEqual({ kind: 'refused', reason: null, status: 403 })

    const server = start()
    server.request.answer(503)
    expect(await failure(server.outcome)).toEqual({ kind: 'server' })

    const network = start()
    network.request.fail()
    expect(await failure(network.outcome)).toEqual({ kind: 'network' })
  })

  test('abort stops the request', async () => {
    const h = start()
    h.controller.abort()
    expect(h.request.aborted).toBe(true)
    const error = await h.outcome
    expect(error).toBeInstanceOf(DOMException)
    expect((error as DOMException).name).toBe('AbortError')
    expect(String((error as Error).message)).not.toContain('X-Amz-Signature')
  })

  test('an aborted signal sends nothing', async () => {
    const controller = new AbortController()
    controller.abort()
    const h = start({ signal: controller.signal })
    expect(h.request.method).toBeNull()
    expect(await h.outcome).toBeInstanceOf(DOMException)
  })

  test(`no progress for ${STALL_LIMIT_MS / 1000} s is a stall`, async () => {
    const h = start()
    await vi.advanceTimersByTimeAsync(STALL_LIMIT_MS - 1)
    h.request.progress(100, 1_000)
    await vi.advanceTimersByTimeAsync(STALL_LIMIT_MS - 1)
    expect(h.request.aborted).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(h.request.aborted).toBe(true)
    expect(await failure(h.outcome)).toEqual({ kind: 'stalled' })
  })

  test('time offline does not count toward the stall', async () => {
    const h = start()
    await vi.advanceTimersByTimeAsync(STALL_LIMIT_MS - 1_000)
    h.network.set(false)
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    expect(h.request.aborted).toBe(false)
    h.network.set(true)
    await vi.advanceTimersByTimeAsync(STALL_LIMIT_MS - 1)
    expect(h.request.aborted).toBe(false)
    h.request.answer(200)
    expect(await h.outcome).toBe('ok')
  })
})
