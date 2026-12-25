// The upload state machine, with fake timers, a fake network, a fake draft and a fake transport.
// Plain TypeScript; it runs in the dom project only to stay clear of the Postgres container.
import { IMAGE_LIMIT_TEXT, MAX_UPLOAD_BYTES } from '@hux/content'

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { livePreviewCount } from '@/components/images/previews'

import {
  type DraftStopReason,
  type DraftWait,
  FAILURE_OUTCOMES,
  type UploadFailure,
  WAIT_OUTCOMES,
} from './outcomes'
import { type UploadQueue, createUploadQueue } from './queue'
import {
  CONFIRM_RETRY,
  CONFIRM_WINDOW_MS,
  CREATE_UPLOAD_BUDGET,
  type CallFailure,
  type ConfirmedImage,
  type DraftGate,
  type Network,
  type PendingUpload,
  UploadCallError,
  type UploadSession,
  type UploadTransport,
  createUploadSession,
  uploadActions,
} from './session'

const SECRET = 'https://uploads.example/u/1?X-Amz-Signature=very-secret'
const MINUTE = 60_000

// -- object URLs, counted -------------------------------------------------------------------

let made = 0
let revoked = 0
beforeEach(() => {
  made = 0
  revoked = 0
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    value: () => `blob:http://localhost/${++made}`,
  })
  Object.defineProperty(URL, 'revokeObjectURL', {
    configurable: true,
    value: () => {
      revoked += 1
    },
  })
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  vi.setSystemTime(new Date('2026-12-17T10:00:00Z'))
})

afterEach(() => {
  vi.useRealTimers()
  Reflect.deleteProperty(URL, 'createObjectURL')
  Reflect.deleteProperty(URL, 'revokeObjectURL')
})

// -- fakes ----------------------------------------------------------------------------------

const JPEG = [0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]

/** A file the session can read the head of. Its bytes resolve as a microtask. */
function imageFile(head: number[] = JPEG, size = 1_000): File {
  const bytes = Uint8Array.from(head)
  return {
    size,
    type: 'image/jpeg',
    slice: () => ({ arrayBuffer: () => Promise.resolve(bytes.buffer) }),
  } as unknown as File
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

const fail = (failure: CallFailure) => Promise.reject(new UploadCallError(failure))
const refused = (reason: string | null, status = 400) => fail({ kind: 'refused', reason, status })

let nextId = 0
/**
 * An address as the server opens it. `expiresAt` is on the server's clock, which in these tests is
 * the fake system time; the session must count `lifetimeMs` on its own clock instead.
 */
function address(ttlMs = 5 * MINUTE): PendingUpload {
  nextId += 1
  const opened = {
    id: `asset-${nextId}`,
    uploadUrl: `${SECRET}&n=${nextId}`,
    headers: { 'content-type': 'image/jpeg' },
    expiresAt: Date.now() + ttlMs,
    lifetimeMs: ttlMs,
  }
  return opened
}

const image = (id: string): ConfirmedImage => ({
  id,
  url: `https://images.example/i/${id}.jpg`,
  width: 640,
  height: 480,
})

type Step<T> = () => Promise<T>

/** A transport answering from scripts, then from the defaults: every call succeeds at once */
function fakeTransport() {
  const creates: Step<PendingUpload>[] = []
  const puts: Step<void>[] = []
  const confirms: Step<ConfirmedImage>[] = []
  const signals: AbortSignal[] = []
  const transport = {
    createUpload: vi.fn<UploadTransport['createUpload']>((_input, signal) => {
      signals.push(signal)
      return creates.shift()?.() ?? Promise.resolve(address())
    }),
    put: vi.fn<UploadTransport['put']>((_pending, _file, { signal, onProgress }) => {
      signals.push(signal)
      const step = puts.shift()
      if (step) return step()
      onProgress(500, 1_000)
      onProgress(1_000, 1_000)
      return Promise.resolve()
    }),
    confirm: vi.fn<UploadTransport['confirm']>((id, signal) => {
      signals.push(signal)
      return confirms.shift()?.() ?? Promise.resolve(image(id))
    }),
  }
  return { transport, creates, puts, confirms, signals }
}

function fakeDraft(id: string | null = 'draft-1') {
  const listeners = new Set<() => void>()
  const gate = {
    draftId: id,
    wait: { kind: 'saving' } as DraftWait,
    ensureStored: vi.fn(),
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    set(change: { draftId?: string | null; wait?: DraftWait }) {
      if (change.draftId !== undefined) gate.draftId = change.draftId
      if (change.wait) gate.wait = change.wait
      for (const listener of [...listeners]) listener()
    },
  }
  return gate satisfies DraftGate & { set: unknown }
}

function fakeNetwork() {
  const listeners = new Set<() => void>()
  let online = true
  const network = {
    online: () => online,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    set(value: boolean) {
      online = value
      for (const listener of [...listeners]) listener()
    },
  }
  return network satisfies Network & { set: unknown }
}

interface Harness {
  session: UploadSession
  queue: UploadQueue
  draft: ReturnType<typeof fakeDraft>
  network: ReturnType<typeof fakeNetwork>
  fake: ReturnType<typeof fakeTransport>
  ready: ReturnType<typeof vi.fn>
}

function harness(
  options: {
    draftId?: string | null
    queue?: UploadQueue
    network?: Harness['network']
    now?: () => number
    onReady?: () => void
  } = {},
): Harness {
  const fake = fakeTransport()
  const draft = fakeDraft(options.draftId === undefined ? 'draft-1' : options.draftId)
  const network = options.network ?? fakeNetwork()
  const queue = options.queue ?? createUploadQueue()
  const ready = vi.fn(options.onReady)
  const session = createUploadSession({
    transport: fake.transport,
    draft,
    network,
    queue,
    onReady: ready,
    random: () => 0.5,
    ...(options.now ? { now: options.now } : {}),
  })
  return { session, queue, draft, network, fake, ready }
}

/** Lets the promise chains run, then `ms` of timers */
const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms)

const phase = (h: Harness, id: string) => h.session.state(id)?.phase

// -- tests ----------------------------------------------------------------------------------

describe('a good run', () => {
  test('goes checking, queued, uploading, processing, ready, and tells the owner once', async () => {
    const h = harness()
    const seen: string[] = []
    const id = h.session.add(imageFile())
    h.session.subscribe(() => {
      const state = h.session.state(id)
      if (state && seen.at(-1) !== state.phase) seen.push(state.phase)
    })
    await tick()
    expect(seen).toEqual(['queued', 'uploading', 'processing', 'ready'])
    expect(h.session.state(id)).toMatchObject({
      phase: 'ready',
      assetId: 'asset-1',
      src: 'https://images.example/i/asset-1.jpg',
      width: 640,
      height: 480,
    })
    expect(h.ready).toHaveBeenCalledTimes(1)
    expect(h.fake.transport.createUpload).toHaveBeenCalledWith(
      { draftId: 'draft-1', contentType: 'image/jpeg', byteSize: 1_000 },
      expect.any(AbortSignal),
    )
    expect(h.queue.held).toBe(0)
  })

  test('reports the progress of the bytes', async () => {
    const h = harness()
    const put = deferred<void>()
    let progress!: (sent: number, total: number) => void
    h.fake.puts.push(() => put.promise)
    h.fake.transport.put.mockImplementationOnce((_p, _f, options) => {
      progress = options.onProgress
      return put.promise
    })
    const id = h.session.add(imageFile())
    await tick()
    expect(h.session.state(id)).toMatchObject({ phase: 'uploading', progress: 0 })
    progress(250, 1_000)
    expect(h.session.state(id)).toMatchObject({ phase: 'uploading', progress: 0.25 })
    put.resolve()
    await tick()
    expect(phase(h, id)).toBe('ready')
  })
})

describe('the checks before anything is sent', () => {
  test('a file over the limit fails at once, and cannot be retried', async () => {
    const h = harness()
    const id = h.session.add(imageFile(JPEG, MAX_UPLOAD_BYTES + 1))
    await tick()
    expect(h.session.state(id)).toMatchObject({ phase: 'failed', reason: 'too-large' })
    expect(uploadActions(h.session.state(id)!)).toEqual({ retry: false, remove: true })
    expect(h.fake.transport.createUpload).not.toHaveBeenCalled()
  })

  test('a file that is not one of the four types fails at once', async () => {
    const h = harness()
    const id = h.session.add(imageFile([...'<svg xmlns='].map((c) => c.charCodeAt(0))))
    await tick()
    expect(h.session.state(id)).toMatchObject({ phase: 'failed', reason: 'not-an-image' })
    expect(h.fake.transport.createUpload).not.toHaveBeenCalled()
  })
})

describe('the createUpload budget', () => {
  test(`a run that keeps failing makes ${CREATE_UPLOAD_BUDGET} calls, then fails`, async () => {
    const h = harness()
    for (let i = 0; i < 10; i += 1) h.fake.creates.push(() => fail({ kind: 'network' }))
    const id = h.session.add(imageFile())
    await tick(60 * MINUTE)
    expect(h.fake.transport.createUpload).toHaveBeenCalledTimes(CREATE_UPLOAD_BUDGET)
    expect(h.session.state(id)).toMatchObject({
      phase: 'failed',
      reason: 'network',
      retryable: true,
    })
  })

  test('addresses that answer too late to use count against the same budget', async () => {
    const h = harness()
    for (let i = 0; i < 10; i += 1) h.fake.creates.push(() => Promise.resolve(address(5_000)))
    const id = h.session.add(imageFile())
    await tick(60 * MINUTE)
    expect(h.fake.transport.createUpload).toHaveBeenCalledTimes(CREATE_UPLOAD_BUDGET)
    expect(h.fake.transport.put).not.toHaveBeenCalled()
    expect(phase(h, id)).toBe('failed')
  })

  test('the worst case: refused PUTs and timeouts mixed still make no more than the budget', async () => {
    const h = harness()
    h.fake.creates.push(() => fail({ kind: 'timeout' }))
    for (let i = 0; i < 10; i += 1)
      h.fake.puts.push(() => fail({ kind: 'refused', reason: null, status: 403 }))
    const id = h.session.add(imageFile())
    await tick(60 * MINUTE)
    expect(h.fake.transport.createUpload).toHaveBeenCalledTimes(3)
    expect(phase(h, id)).toBe('failed')
  })

  test('a call that never answers is stopped at its time limit and counted', async () => {
    const h = harness()
    for (let i = 0; i < 3; i += 1) h.fake.creates.push(() => new Promise(() => undefined))
    const id = h.session.add(imageFile())
    await tick(10 * MINUTE)
    expect(h.fake.transport.createUpload).toHaveBeenCalledTimes(3)
    expect(h.fake.signals.slice(0, 3).every((signal) => signal.aborted)).toBe(true)
    expect(phase(h, id)).toBe('failed')
  })

  test('Retry by hand reuses the open upload while its address has time left', async () => {
    const h = harness()
    for (let i = 0; i < 3; i += 1) h.fake.puts.push(() => fail({ kind: 'network' }))
    const id = h.session.add(imageFile())
    await tick(10_000)
    expect(h.session.state(id)).toMatchObject({ phase: 'failed', reason: 'network' })
    expect(h.fake.transport.createUpload).toHaveBeenCalledTimes(1)

    h.session.retry(id)
    await tick()
    expect(phase(h, id)).toBe('ready')
    expect(h.fake.transport.createUpload).toHaveBeenCalledTimes(1)
    expect(h.fake.transport.put).toHaveBeenCalledTimes(4)
  })

  test('Retry by hand after the bytes arrived confirms again without sending them', async () => {
    const h = harness()
    h.fake.confirms.push(() => refused('storage-unavailable', 503))
    const id = h.session.add(imageFile())
    await tick()
    expect(h.session.state(id)).toMatchObject({
      phase: 'failed',
      reason: 'storage-unavailable',
    })

    // The bytes arrived, so a retry confirms again without sending them.
    h.session.retry(id)
    await tick()
    expect(phase(h, id)).toBe('ready')
    expect(h.fake.transport.put).toHaveBeenCalledTimes(1)
    expect(h.fake.transport.createUpload).toHaveBeenCalledTimes(1)
  })
})

describe('the outcomes', () => {
  test('every failure has a message with no address, and the limits come from the shared text', () => {
    for (const [reason, outcome] of Object.entries(FAILURE_OUTCOMES)) {
      expect(outcome.message, reason).not.toMatch(/https?:|blob:/)
    }
    expect(FAILURE_OUTCOMES['too-large'].message).toContain(IMAGE_LIMIT_TEXT.uploadSize)
    expect(FAILURE_OUTCOMES['asset-too-large'].message).toContain(IMAGE_LIMIT_TEXT.uploadSize)
    expect(FAILURE_OUTCOMES['asset-too-wide-or-tall'].message).toContain(IMAGE_LIMIT_TEXT.side)
    expect(FAILURE_OUTCOMES['asset-too-many-pixels'].message).toContain(
      IMAGE_LIMIT_TEXT.framePixels,
    )
    expect(FAILURE_OUTCOMES['asset-too-many-frames'].message).toContain(IMAGE_LIMIT_TEXT.frames)
    expect(FAILURE_OUTCOMES['upload-limit-reached'].message).toContain(IMAGE_LIMIT_TEXT.perDay)
    expect(FAILURE_OUTCOMES['not-an-image'].message).toContain(IMAGE_LIMIT_TEXT.types)
    // A message that types a number of its own fails here: only the shared text may name one.
    for (const [reason, { message }] of Object.entries(FAILURE_OUTCOMES)) {
      const rest = Object.values(IMAGE_LIMIT_TEXT).reduce(
        (left, part) => left.replace(part, ''),
        message,
      )
      expect(rest, reason).not.toMatch(/\d/)
    }
  })

  const confirmRefusals: [string, UploadFailure][] = [
    ['asset-not-an-image', 'asset-not-an-image'],
    ['asset-type-mismatch', 'asset-type-mismatch'],
    ['asset-too-large', 'asset-too-large'],
    ['asset-too-many-pixels', 'asset-too-many-pixels'],
    ['asset-too-wide-or-tall', 'asset-too-wide-or-tall'],
    ['asset-too-many-frames', 'asset-too-many-frames'],
    ['asset-animation-too-large', 'asset-animation-too-large'],
    ['asset-processing-timeout', 'asset-processing-timeout'],
    ['asset-upload-expired', 'asset-upload-expired'],
    ['asset-not-found', 'asset-not-found'],
    ['storage-unavailable', 'storage-unavailable'],
    ['something-new', 'server'],
  ]

  test.for(confirmRefusals)('a confirm refused with %s shows %s', async ([reason, failure]) => {
    const h = harness()
    h.fake.confirms.push(() => refused(reason))
    const id = h.session.add(imageFile())
    await tick()
    expect(h.session.state(id)).toMatchObject({
      phase: 'failed',
      reason: failure,
      message: FAILURE_OUTCOMES[failure].message,
      retryable: FAILURE_OUTCOMES[failure].retryable,
    })
    expect(h.fake.transport.confirm).toHaveBeenCalledTimes(1)
  })

  const createRefusals: [string | null, number, UploadFailure][] = [
    ['asset-type-not-allowed', 400, 'asset-type-not-allowed'],
    ['asset-too-large', 400, 'asset-too-large'],
    ['upload-limit-reached', 429, 'upload-limit-reached'],
    ['draft-not-found', 404, 'draft-not-found'],
    ['storage-unavailable', 503, 'storage-unavailable'],
    [null, 401, 'signed-out'],
  ]

  test.for(createRefusals)(
    'a createUpload refused with %s (%i) shows %s, once',
    async ([reason, status, failure]) => {
      const h = harness()
      h.fake.creates.push(() => refused(reason, status))
      const id = h.session.add(imageFile())
      await tick()
      expect(h.session.state(id)).toMatchObject({ phase: 'failed', reason: failure })
      expect(h.fake.transport.createUpload).toHaveBeenCalledTimes(1)
    },
  )

  test('a confirm that answers missing sends the bytes again on the same address', async () => {
    const h = harness()
    h.fake.confirms.push(() => refused('asset-upload-missing', 412))
    const id = h.session.add(imageFile())
    await tick(5_000)
    expect(phase(h, id)).toBe('ready')
    expect(h.fake.transport.put).toHaveBeenCalledTimes(2)
    expect(h.fake.transport.createUpload).toHaveBeenCalledTimes(1)
  })

  test('a busy confirm is asked again with backoff, within the window', async () => {
    const h = harness()
    for (let i = 0; i < 3; i += 1) h.fake.confirms.push(() => refused('asset-busy', 409))
    const id = h.session.add(imageFile())
    await tick()
    expect(h.fake.transport.confirm).toHaveBeenCalledTimes(1)
    await tick(2_000)
    expect(h.fake.transport.confirm).toHaveBeenCalledTimes(2)
    await tick(4_000)
    expect(h.fake.transport.confirm).toHaveBeenCalledTimes(3)
    await tick(8_000)
    expect(phase(h, id)).toBe('ready')
  })

  test('a confirm busy for the whole window fails, retryable', async () => {
    const h = harness()
    h.fake.transport.confirm.mockImplementation(() => refused('asset-busy', 409))
    const id = h.session.add(imageFile())
    await tick(CONFIRM_WINDOW_MS + MINUTE)
    expect(h.session.state(id)).toMatchObject({
      phase: 'failed',
      reason: 'confirm-timeout',
      retryable: true,
    })
    const calls = h.fake.transport.confirm.mock.calls.length
    await tick(10 * MINUTE)
    expect(h.fake.transport.confirm).toHaveBeenCalledTimes(calls)
  })
})

describe('waiting for the draft', () => {
  const waits: [DraftWait, keyof typeof WAIT_OUTCOMES][] = [
    [{ kind: 'saving' }, 'saving'],
    [{ kind: 'retrying' }, 'retrying'],
    [{ kind: 'offline' }, 'offline'],
    ...(
      [
        'draft-limit-reached',
        'signed-out',
        'draft-too-large',
        'draft-body-invalid',
        'failed',
        'not-saved',
      ] as DraftStopReason[]
    ).map((reason): [DraftWait, keyof typeof WAIT_OUTCOMES] => [
      { kind: 'stopped', reason },
      reason,
    ]),
  ]

  test.for(waits)('%o: says its line, offers its actions, holds no slot', async ([wait, key]) => {
    const h = harness({ draftId: null })
    h.draft.set({ wait })
    const id = h.session.add(imageFile())
    await tick()
    const state = h.session.state(id)!
    expect(state).toMatchObject({
      phase: 'waiting-for-draft',
      wait,
      message: WAIT_OUTCOMES[key].message,
    })
    expect(uploadActions(state)).toEqual({ retry: WAIT_OUTCOMES[key].retry, remove: true })
    expect(h.queue.held).toBe(0)
    expect(h.queue.waiting).toBe(0)
    expect(h.draft.ensureStored).toHaveBeenCalledTimes(1)
    expect(h.fake.transport.createUpload).not.toHaveBeenCalled()

    h.session.retry(id)
    expect(h.draft.ensureStored).toHaveBeenCalledTimes(2)

    h.draft.set({ draftId: 'draft-9' })
    await tick()
    expect(phase(h, id)).toBe('ready')
    expect(h.fake.transport.createUpload.mock.calls[0]?.[0].draftId).toBe('draft-9')
  })

  test('the line follows the draft: saving, retrying, offline, stopped', async () => {
    const h = harness({ draftId: null })
    const id = h.session.add(imageFile())
    await tick()
    for (const wait of [
      { kind: 'retrying' },
      { kind: 'offline' },
      { kind: 'stopped', reason: 'draft-limit-reached' },
    ] as DraftWait[]) {
      h.draft.set({ wait })
      expect(h.session.state(id)).toMatchObject({ phase: 'waiting-for-draft', wait })
    }
  })

  test('three uploads in flight do not hold up an image that waits for its own draft', async () => {
    const queue = createUploadQueue()
    const busy = harness({ queue })
    for (let i = 0; i < 3; i += 1) busy.fake.puts.push(() => new Promise(() => undefined))
    for (let i = 0; i < 3; i += 1) busy.session.add(imageFile())
    await tick()
    expect(queue.held).toBe(3)

    const waiting = harness({ queue, draftId: null })
    const id = waiting.session.add(imageFile())
    await tick()
    expect(phase(waiting, id)).toBe('waiting-for-draft')
    expect(queue.waiting).toBe(0)
  })
})

describe('time', () => {
  const jump = () => vi.setSystemTime(Date.now() + 10 * MINUTE)

  test('the clock jumps 10 minutes while waiting for the draft: the upload goes on as usual', async () => {
    const h = harness({ draftId: null })
    const id = h.session.add(imageFile())
    await tick()
    jump()
    h.draft.set({ draftId: 'draft-1' })
    await tick()
    expect(phase(h, id)).toBe('ready')
    expect(h.fake.transport.createUpload).toHaveBeenCalledTimes(1)
  })

  test('the clock jumps 10 minutes while queued: the address is opened when the slot comes', async () => {
    const queue = createUploadQueue(1)
    const h = harness({ queue })
    const hold = deferred<void>()
    h.fake.puts.push(() => hold.promise)
    const first = h.session.add(imageFile())
    const second = h.session.add(imageFile())
    await tick()
    expect(phase(h, second)).toBe('queued')
    jump()
    hold.resolve()
    await tick()
    expect(phase(h, first)).toBe('ready')
    expect(phase(h, second)).toBe('ready')
    expect(h.fake.transport.createUpload).toHaveBeenCalledTimes(2)
  })

  test('the clock jumps 10 minutes while uploading: the PUT that started still counts', async () => {
    const h = harness()
    const hold = deferred<void>()
    h.fake.puts.push(() => hold.promise)
    const id = h.session.add(imageFile())
    await tick()
    expect(phase(h, id)).toBe('uploading')
    jump()
    hold.resolve()
    await tick()
    expect(phase(h, id)).toBe('ready')
  })

  test('the clock jumps 10 minutes while processing: the confirm that is due goes once, then the window is over', async () => {
    const h = harness()
    h.fake.transport.confirm.mockImplementation(() => refused('asset-busy', 409))
    const id = h.session.add(imageFile())
    await tick()
    expect(phase(h, id)).toBe('processing')
    jump()
    await tick(2_500)
    expect(h.fake.transport.confirm).toHaveBeenCalledTimes(2)
    expect(h.session.state(id)).toMatchObject({ phase: 'failed', reason: 'confirm-timeout' })
  })

  test('the clock jumps 10 minutes after a failure: Retry opens a new address', async () => {
    const h = harness()
    for (let i = 0; i < 3; i += 1) h.fake.puts.push(() => fail({ kind: 'network' }))
    const id = h.session.add(imageFile())
    await tick(10_000)
    expect(phase(h, id)).toBe('failed')
    jump()
    h.session.retry(id)
    await tick()
    expect(phase(h, id)).toBe('ready')
    expect(h.fake.transport.createUpload).toHaveBeenCalledTimes(2)
  })

  test('the clock jumps 10 minutes when ready or canceled: nothing is sent', async () => {
    const h = harness()
    const done = h.session.add(imageFile())
    await tick()
    const hold = deferred<void>()
    h.fake.puts.push(() => hold.promise)
    const canceled = h.session.add(imageFile())
    await tick()
    h.session.cancel(canceled)
    const calls = h.fake.transport.createUpload.mock.calls.length
    jump()
    await tick(MINUTE)
    expect(phase(h, done)).toBe('ready')
    expect(phase(h, canceled)).toBe('canceled')
    expect(h.fake.transport.createUpload).toHaveBeenCalledTimes(calls)
  })

  test('offline pauses the attempts, and they go on when back online', async () => {
    const h = harness()
    h.fake.creates.push(() => fail({ kind: 'network' }))
    const id = h.session.add(imageFile())
    await tick()
    h.network.set(false)
    await tick(30 * MINUTE)
    expect(h.fake.transport.createUpload).toHaveBeenCalledTimes(1)
    h.network.set(true)
    await tick(1_000)
    expect(h.fake.transport.createUpload).toHaveBeenCalledTimes(2)
    await tick()
    expect(phase(h, id)).toBe('ready')
  })

  test('time offline does not use up the confirm window', async () => {
    const h = harness()
    for (let i = 0; i < 2; i += 1) h.fake.confirms.push(() => refused('asset-busy', 409))
    const id = h.session.add(imageFile())
    await tick()
    h.network.set(false)
    await tick(30 * MINUTE)
    expect(h.fake.transport.confirm).toHaveBeenCalledTimes(1)
    h.network.set(true)
    await tick(2_000)
    await tick(4_000)
    expect(phase(h, id)).toBe('ready')
  })

  test('a session disposed mid-flight frees its slots for the rest of the tab', async () => {
    const queue = createUploadQueue()
    const h = harness({ queue })
    for (let i = 0; i < 4; i += 1) h.fake.puts.push(() => new Promise(() => undefined))
    for (let i = 0; i < 4; i += 1) h.session.add(imageFile())
    await tick()
    expect(queue.held).toBe(3)
    expect(queue.waiting).toBe(1)
    const putSignals = h.fake.transport.put.mock.calls.map(([, , options]) => options.signal)
    expect(putSignals).toHaveLength(3)

    h.session.dispose()
    expect(queue.held).toBe(0)
    expect(queue.waiting).toBe(0)
    expect(putSignals.every((signal) => signal.aborted)).toBe(true)

    const other = harness({ queue })
    const id = other.session.add(imageFile())
    await tick()
    expect(phase(other, id)).toBe('ready')
    await tick(60 * MINUTE)
    expect(h.fake.transport.confirm).not.toHaveBeenCalled()
  })
})

describe('cancel and retry', () => {
  test('cancel stops the PUT, frees the slot, and keeps the record for an undo', async () => {
    const h = harness()
    h.fake.puts.push(() => new Promise(() => undefined))
    const id = h.session.add(imageFile())
    await tick()
    h.session.cancel(id)
    expect(h.session.state(id)).toEqual({ phase: 'canceled' })
    expect(uploadActions(h.session.state(id)!)).toEqual({ retry: true, remove: true })
    expect(h.fake.signals.at(-1)?.aborted).toBe(true)
    expect(h.queue.held).toBe(0)

    h.session.retry(id)
    await tick()
    expect(phase(h, id)).toBe('ready')
  })

  test('an image that is ready is not canceled: removing it is an ordinary edit', async () => {
    const h = harness()
    const id = h.session.add(imageFile())
    await tick()
    h.session.cancel(id)
    expect(phase(h, id)).toBe('ready')
  })

  test('a ready image no longer shown releases its preview and keeps its asset', async () => {
    const h = harness()
    const before = livePreviewCount()
    const id = h.session.add(imageFile())
    await tick()
    expect(livePreviewCount()).toBe(before + 1)
    h.session.cancel(id)
    expect(h.session.state(id)).toMatchObject({
      phase: 'ready',
      preview: null,
      assetId: expect.any(String) as string,
    })
    expect(livePreviewCount()).toBe(before)
  })

  test('a file refused for good stays refused when it leaves: no Retry, nothing asked again', async () => {
    const h = harness()
    h.fake.confirms.push(() => refused('asset-too-many-pixels'))
    const id = h.session.add(imageFile())
    await tick()
    expect(uploadActions(h.session.state(id)!).retry).toBe(false)

    h.session.cancel(id)
    expect(h.session.state(id)).toMatchObject({ phase: 'failed', retryable: false, preview: null })
    expect(uploadActions(h.session.state(id)!)).toEqual({ retry: false, remove: true })

    h.session.retry(id)
    await tick()
    expect(h.fake.transport.confirm).toHaveBeenCalledTimes(1)
    expect(phase(h, id)).toBe('failed')
  })

  test('a failure with a Retry still becomes canceled when it leaves, and Retry starts again', async () => {
    const h = harness()
    h.fake.confirms.push(() => refused('storage-unavailable'))
    const id = h.session.add(imageFile())
    await tick()
    expect(h.session.state(id)).toMatchObject({ phase: 'failed', retryable: true })
    h.session.cancel(id)
    expect(phase(h, id)).toBe('canceled')
  })

  test('an id the session never made resolves to nothing', () => {
    const h = harness()
    expect(h.session.state('up-from-another-tab')).toBeUndefined()
  })
})

describe('the secret', () => {
  test('the signed address is in no state, in a good run or a failed PUT or a failed confirm', async () => {
    const h = harness()
    const seen: string[] = []
    const ids: string[] = []
    h.session.subscribe(() => {
      for (const id of ids) seen.push(JSON.stringify(h.session.state(id)))
    })
    ids.push(h.session.add(imageFile()))
    await tick()
    h.fake.puts.push(() => fail({ kind: 'refused', reason: null, status: 400 }))
    ids.push(h.session.add(imageFile()))
    await tick()
    h.fake.confirms.push(() => refused('asset-not-an-image'))
    ids.push(h.session.add(imageFile()))
    await tick()
    expect(ids.map((id) => phase(h, id))).toEqual(['ready', 'failed', 'failed'])
    expect(seen.length).toBeGreaterThan(10)
    for (const state of seen) expect(state).not.toContain('X-Amz-Signature')
  })

  test('the transport error carries only its kind', () => {
    const error = new UploadCallError({ kind: 'refused', reason: 'asset-busy', status: 409 })
    expect(error.message).toBe('Upload call failed: refused')
  })
})

describe('previews', () => {
  test('every preview made is released: loaded, canceled, failed then removed, disposed', async () => {
    const h = harness()
    const loaded = h.session.add(imageFile())
    await tick()
    h.session.imageLoaded(loaded)
    // Released when the ready image has drawn, not later at dispose
    expect(revoked).toBe(1)
    expect(h.session.state(loaded)).toMatchObject({ phase: 'ready', preview: null })

    h.fake.puts.push(() => new Promise(() => undefined))
    const canceled = h.session.add(imageFile())
    await tick()
    h.session.cancel(canceled)
    h.session.retry(canceled)
    await tick()
    h.session.cancel(canceled)

    h.fake.confirms.push(() => refused('asset-too-many-frames'))
    const failed = h.session.add(imageFile())
    await tick()
    expect(phase(h, failed)).toBe('failed')
    h.session.cancel(failed)

    h.fake.puts.push(() => new Promise(() => undefined))
    h.session.add(imageFile())
    h.session.add(imageFile())
    await tick()
    h.session.dispose()

    expect(made).toBe(6)
    expect(revoked).toBe(made)
    expect(livePreviewCount()).toBe(0)
  })
})

describe('one clock for the address', () => {
  test.for([
    ['ten minutes ahead of the server', 10 * MINUTE],
    ['ten minutes behind the server', -10 * MINUTE],
  ] as const)('a browser clock %s: one createUpload, one PUT, ready', async ([, skew]) => {
    const h = harness({ now: () => Date.now() + skew })
    const id = h.session.add(imageFile())
    await tick()
    expect(phase(h, id)).toBe('ready')
    expect(h.fake.transport.createUpload).toHaveBeenCalledTimes(1)
    expect(h.fake.transport.put).toHaveBeenCalledTimes(1)
  })

  test('a clock behind the server does not keep an address the server is about to end', async () => {
    const h = harness({ now: () => Date.now() - 10 * MINUTE })
    h.fake.creates.push(() => Promise.resolve(address(5_000)))
    const id = h.session.add(imageFile())
    await tick(10_000)
    expect(phase(h, id)).toBe('ready')
    expect(h.fake.transport.createUpload).toHaveBeenCalledTimes(2)
    expect(h.fake.transport.put.mock.calls.map(([pending]) => pending.id)).toEqual([
      'asset-' + nextId,
    ])
  })

  test('the lifetime is counted from when createUpload was sent, not from its answer', async () => {
    const h = harness()
    // The answer takes 4 minutes 50 s: 10 s of the 5 minutes are left, too few to start a PUT.
    h.fake.creates.push(
      () => new Promise((resolve) => setTimeout(() => resolve(address(5 * MINUTE)), 14_000)),
    )
    const id = h.session.add(imageFile())
    await tick()
    vi.setSystemTime(Date.now() + 4 * MINUTE + 36_000)
    await tick(14_000)
    await tick(5_000)
    expect(phase(h, id)).toBe('ready')
    expect(h.fake.transport.createUpload).toHaveBeenCalledTimes(2)
  })
})

describe('Retry after each answer of confirm', () => {
  // What Retry does after a confirm answered this: confirm the same upload again, start a new
  // upload, or nothing (Retry is not offered). Every answer confirm can give has a row.
  const cases: [string, number, 'confirm-again' | 'new-upload' | 'none'][] = [
    ['asset-not-an-image', 422, 'none'],
    ['asset-type-mismatch', 422, 'none'],
    ['asset-too-large', 413, 'none'],
    ['asset-too-many-pixels', 422, 'none'],
    ['asset-too-wide-or-tall', 422, 'none'],
    ['asset-too-many-frames', 422, 'none'],
    ['asset-animation-too-large', 422, 'none'],
    ['asset-processing-timeout', 422, 'new-upload'],
    ['asset-upload-expired', 412, 'new-upload'],
    ['asset-not-found', 404, 'new-upload'],
    ['storage-unavailable', 503, 'confirm-again'],
    ['signed-out', 401, 'confirm-again'],
    ['something-new', 400, 'new-upload'],
  ]

  test('the table covers every answer the session knows', () => {
    expect(Object.keys(CONFIRM_RETRY).sort()).toEqual(
      [
        ...cases.map(([reason]) => reason).filter((r) => r !== 'something-new'),
        'asset-busy',
        'asset-upload-missing',
        'server',
      ].sort(),
    )
  })

  test.for(cases)('after %s (%i), Retry: %s', async ([reason, status, next]) => {
    const h = harness()
    h.fake.confirms.push(() => refused(reason === 'signed-out' ? null : reason, status))
    const id = h.session.add(imageFile())
    await tick()
    expect(phase(h, id)).toBe('failed')
    const retry = uploadActions(h.session.state(id)!).retry
    expect(retry).toBe(next !== 'none')
    if (!retry) return

    h.session.retry(id)
    await tick()
    expect(phase(h, id)).toBe('ready')
    const confirmed = h.fake.transport.confirm.mock.calls.map(([assetId]) => assetId)
    if (next === 'confirm-again') {
      expect(h.fake.transport.createUpload).toHaveBeenCalledTimes(1)
      expect(h.fake.transport.put).toHaveBeenCalledTimes(1)
      expect(confirmed).toEqual([confirmed[0], confirmed[0]])
    } else {
      expect(h.fake.transport.createUpload).toHaveBeenCalledTimes(2)
      expect(h.fake.transport.put).toHaveBeenCalledTimes(2)
      expect(confirmed[1]).not.toBe(confirmed[0])
    }
  })

  test('after the confirm window ends, Retry confirms the same upload again', async () => {
    const h = harness()
    h.fake.transport.confirm.mockImplementation(() => refused('asset-busy', 409))
    const id = h.session.add(imageFile())
    await tick(CONFIRM_WINDOW_MS + MINUTE)
    expect(h.session.state(id)).toMatchObject({ phase: 'failed', reason: 'confirm-timeout' })
    h.fake.transport.confirm.mockImplementation((assetId) => Promise.resolve(image(assetId)))
    h.session.retry(id)
    await tick()
    expect(phase(h, id)).toBe('ready')
    expect(h.fake.transport.createUpload).toHaveBeenCalledTimes(1)
  })
})

describe('a reason off the wire', () => {
  test.for(['constructor', '__proto__', 'toString', 'hasOwnProperty'])(
    'a refusal with reason %s is a server failure, with a message',
    async (reason) => {
      const h = harness()
      h.fake.confirms.push(() => refused(reason, 400))
      const id = h.session.add(imageFile())
      await tick()
      expect(h.session.state(id)).toMatchObject({
        phase: 'failed',
        reason: 'server',
        message: FAILURE_OUTCOMES.server.message,
        retryable: true,
      })

      const other = harness()
      other.fake.creates.push(() => refused(reason, 400))
      const created = other.session.add(imageFile())
      await tick()
      expect(other.session.state(created)).toMatchObject({ phase: 'failed', reason: 'server' })
    },
  )
})

describe('onReady', () => {
  test('a callback that throws leaves the image ready', async () => {
    const h = harness({
      onReady: () => {
        throw new Error('the editor refused')
      },
    })
    const id = h.session.add(imageFile())
    await tick()
    expect(h.ready).toHaveBeenCalledTimes(1)
    expect(phase(h, id)).toBe('ready')
    expect(h.queue.held).toBe(0)
  })
})

describe('the address left before a PUT', () => {
  test('a PUT is not sent on an address the retry wait brought under 15 s', async () => {
    const h = harness()
    // 15.5 s: enough for the first PUT; after its failure and the 1 s wait, 14.5 s is not.
    h.fake.creates.push(() => Promise.resolve(address(15_500)))
    h.fake.puts.push(() => fail({ kind: 'network' }))
    const id = h.session.add(imageFile())
    await tick(10_000)
    expect(phase(h, id)).toBe('ready')
    const used = h.fake.transport.put.mock.calls.map(([pending]) => pending.id)
    expect(used).toHaveLength(2)
    expect(used[1]).not.toBe(used[0])
  })
})
