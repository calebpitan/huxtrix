import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import {
  DraftSaveQueue,
  type DraftSaveQueueOptions,
  type DraftSaveSource,
  type DraftSaveStatus,
  REQUEST_TIMEOUT_MS,
  RETRY_BASE_MS,
  RETRY_MAX_MS,
  SAVE_DELAY_MS,
  SAVE_MAX_WAIT_MS,
  type SaveOutcome,
  type SaveRequest,
  type StopReason,
  encodedRequestBytes,
} from './draft-save-queue'
import { utf8Length } from './saved-body'
import { NEW_DRAFT_FIELDS, SAVED_FIELDS, type SaveChanges, type SavedFields } from './saved-fields'
import { createSavedRevisions } from './saved-revisions'

const ID = '01JF0000000000000000000000'

const paragraph = (text: string) => ({ type: 'p', children: [{ text }] })

interface Call {
  request: SaveRequest
  /** A deep copy taken when the request left */
  sent: SaveRequest
  signal: AbortSignal
  answer: (outcome: SaveOutcome) => Promise<void>
  fail: (error: Error) => Promise<void>
  answered: boolean
}

/**
 * The last request matches `expected`, and its changes are exactly `expected.changes` when given:
 * no field is sent that is not listed.
 */
function expectSent(expected: Partial<SaveRequest>) {
  const { request } = harness.last()
  expect(request).toMatchObject(expected)
  if (expected.changes) expect(request.changes).toEqual(expected.changes)
}

/** Lets the promise callbacks run, and the timers due now. */
const settle = () => vi.advanceTimersByTimeAsync(0)

let harness: ReturnType<typeof createHarness>

function createHarness(
  options: {
    draftId?: string | null
    revision?: number
    confirmed?: SavedFields
    bodyLimits?: DraftSaveQueueOptions['bodyLimits']
    keepaliveMaxBytes?: number
    random?: number
    manual?: boolean
    resend?: SaveRequest
  } = {},
) {
  const revision = options.revision ?? 0
  const confirmed = options.confirmed ?? { ...NEW_DRAFT_FIELDS }
  const { body: confirmedBody, ...confirmedFields } = confirmed
  const source: DraftSaveSource = { fields: { ...confirmedFields }, body: confirmedBody }

  const calls: Call[] = []
  let concurrent = 0
  let maxConcurrent = 0
  let online = true
  const onlineListeners = new Set<() => void>()
  let saveIds = 0
  let reads = 0
  const record = createSavedRevisions(null)
  const onSaved = vi.fn()

  const queue = new DraftSaveQueue({
    draftId: options.draftId === undefined ? ID : options.draftId,
    revision,
    confirmed,
    read: () => {
      reads++
      return { fields: { ...source.fields }, body: source.body }
    },
    bodyLimits: options.bodyLimits ?? { maxBytes: 1_000_000, maxDepth: 64 },
    keepaliveMaxBytes: options.keepaliveMaxBytes ?? 65_536,
    record,
    onSaved,
    manual: options.manual,
    ...(options.resend ? { resend: options.resend } : {}),
    env: {
      isOnline: () => online,
      onOnline: (listener) => {
        onlineListeners.add(listener)
        return () => onlineListeners.delete(listener)
      },
      random: () => options.random ?? 0.5,
      newSaveId: () => `save-${++saveIds}`,
    },
    transport: {
      send: (request, { signal }) => {
        concurrent++
        maxConcurrent = Math.max(maxConcurrent, concurrent)
        return new Promise<SaveOutcome>((resolve, reject) => {
          const call: Call = {
            request,
            sent: structuredClone(request),
            signal,
            answered: false,
            answer: async (outcome) => {
              if (!call.answered) concurrent--
              call.answered = true
              resolve(outcome)
              await settle()
            },
            fail: async (error: Error) => {
              if (!call.answered) concurrent--
              call.answered = true
              reject(error)
              await settle()
            },
          }
          // An aborted request no longer counts as in flight.
          signal.addEventListener('abort', () => {
            if (!call.answered) {
              call.answered = true
              concurrent--
            }
          })
          calls.push(call)
        })
      },
    },
  })

  const statuses: DraftSaveStatus[] = []
  queue.subscribe(() => statuses.push(queue.getStatus()))

  return {
    queue,
    source,
    calls,
    record,
    onSaved,
    statuses,
    get reads() {
      return reads
    },
    get saveIdsTaken() {
      return saveIds
    },
    get maxConcurrent() {
      return maxConcurrent
    },
    setOnline(value: boolean) {
      online = value
      if (value) for (const listener of [...onlineListeners]) listener()
    },
    get onlineListeners() {
      return onlineListeners.size
    },
    /** Changes one field and tells the queue */
    change<K extends keyof DraftSaveSource['fields']>(
      name: K,
      value: DraftSaveSource['fields'][K],
    ) {
      source.fields[name] = value
      queue.markChanged(name)
    },
    changeBody(value: unknown) {
      source.body = value
      queue.markChanged('body')
    },
    last(): Call {
      const call = calls.at(-1)
      if (!call) throw new Error('no request was sent')
      return call
    },
    saved(revision: number, created = false): SaveOutcome {
      return { kind: 'saved', id: ID, revision, created, savedAt: new Date(0) }
    },
  }
}

/** A queue for a draft the server holds at revision 1, with a title and a body */
function savedDraft(options: Parameters<typeof createHarness>[0] = {}) {
  return createHarness({
    revision: 1,
    confirmed: { ...NEW_DRAFT_FIELDS, title: 'Title', body: [paragraph('one')] },
    ...options,
  })
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  // Every test: never two requests in flight, and no request carries anything but saved fields.
  expect(harness.maxConcurrent).toBeLessThanOrEqual(1)
  for (const call of harness.calls) {
    for (const [key, value] of Object.entries(call.request.changes)) {
      expect(SAVED_FIELDS).toContain(key)
      expect(value).not.toBeUndefined()
    }
    expect(Object.keys(call.request).sort()).toEqual(['baseRevision', 'changes', 'id', 'saveId'])
  }
  vi.useRealTimers()
})

describe('timing', () => {
  test('a change is sent 3 s after the last change; a second change at 2 s moves it to 5 s', async () => {
    harness = savedDraft()
    harness.change('title', 'A')
    await vi.advanceTimersByTimeAsync(2_000)
    harness.change('title', 'AB')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS - 1)
    expect(harness.calls).toHaveLength(0)

    await vi.advanceTimersByTimeAsync(1)
    expect(harness.calls).toHaveLength(1)
    expect(harness.last().request.changes).toEqual({ title: 'AB' })
  })

  test('typing without a pause sends at least every 60 s', async () => {
    harness = savedDraft()
    for (let elapsed = 0; elapsed < SAVE_MAX_WAIT_MS; elapsed += 1_000) {
      harness.changeBody([paragraph(`one ${elapsed}`)])
      await vi.advanceTimersByTimeAsync(1_000)
    }
    expect(harness.calls).toHaveLength(1)
  })

  test('nothing is read or serialised per change: only when a request is built', async () => {
    harness = savedDraft()
    for (let index = 0; index < 100; index++) harness.changeBody([paragraph(`x${index}`)])
    expect(harness.reads).toBe(0)
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(harness.reads).toBe(1)
  })

  test('the status notifies on a change of phase only: 100 changes, one notification', () => {
    harness = savedDraft()
    for (let index = 0; index < 100; index++) harness.change('title', `t${index}`)
    expect(harness.statuses.map((status) => status.phase)).toEqual(['waiting'])
  })
})

describe('one request at a time', () => {
  test('changes during a request are merged into one next request, sent when it answers', async () => {
    harness = savedDraft()
    harness.change('title', 'A')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)

    harness.change('subtitle', 'S')
    harness.change('title', 'AB')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS * 5)
    expect(harness.calls).toHaveLength(1)
    expect(harness.queue.getStatus()).toMatchObject({ phase: 'saving', unsaved: true })

    await harness.calls[0]?.answer(harness.saved(2))
    // The changes were made long ago: they go at once, on the answered revision.
    expect(harness.calls).toHaveLength(2)
    expectSent({
      baseRevision: 2,
      changes: { title: 'AB', subtitle: 'S' },
    })
  })

  test('on saved the base moves to the answered revision, and changes wait their delay', async () => {
    harness = savedDraft()
    harness.change('title', 'A')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    harness.change('title', 'AB')
    await harness.last().answer(harness.saved(7))
    expect(harness.calls).toHaveLength(1)

    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expectSent({ baseRevision: 7, changes: { title: 'AB' } })
    expect(harness.queue.revision).toBe(7)
  })

  test('two changes that cancel out send nothing, and the status returns to saved', async () => {
    harness = savedDraft()
    harness.change('title', 'Other')
    harness.change('title', 'Title')
    harness.changeBody([{ children: [{ text: 'one' }], type: 'p' }])
    expect(harness.queue.getStatus().phase).toBe('waiting')

    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(harness.calls).toHaveLength(0)
    expect(harness.queue.getStatus()).toMatchObject({ phase: 'saved', unsaved: false })
  })
})

describe('the identical retry', () => {
  test('a retry sends the same request object; new changes go in the next one, on the answered revision', async () => {
    harness = savedDraft()
    harness.change('title', 'A')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    const first = harness.last()
    await first.answer({ kind: 'retry' })
    expect(harness.queue.getStatus().phase).toBe('failed')

    harness.change('title', 'AB')
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS)
    const second = harness.last()
    expect(second.request).toBe(first.request)
    expect(second.request).toEqual(first.sent)
    expect(Object.isFrozen(second.request)).toBe(true)
    expect(Object.isFrozen(second.request.changes)).toBe(true)

    // The first attempt had landed: the server answers the repeat with that write's revision.
    await second.answer(harness.saved(2))
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(harness.calls).toHaveLength(3)
    expectSent({
      baseRevision: 2,
      changes: { title: 'AB' },
      saveId: 'save-2',
    })
  })

  test('a thrown error counts as no answer', async () => {
    harness = savedDraft()
    harness.change('title', 'A')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    await harness.last().fail(new TypeError('Failed to fetch'))
    expect(harness.queue.getStatus().phase).toBe('failed')
  })

  test('no answer within 30 s: aborted and retried, identical; the late answer is ignored', async () => {
    harness = savedDraft()
    harness.change('title', 'A')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    const first = harness.last()

    await vi.advanceTimersByTimeAsync(29_999)
    expect(first.signal.aborted).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(REQUEST_TIMEOUT_MS).toBe(30_000)
    expect(first.signal.aborted).toBe(true)
    expect(harness.queue.getStatus().phase).toBe('failed')

    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS)
    expect(harness.calls).toHaveLength(2)
    expect(harness.last().request).toBe(first.request)

    await first.answer(harness.saved(9))
    // The retry is still out, after a failure: failed until a save is confirmed.
    expect(harness.queue.getStatus().phase).toBe('failed')
    expect(harness.queue.revision).toBe(1)
  })

  test('backoff doubles from 1 s and stops at 30 s', async () => {
    harness = savedDraft()
    harness.change('title', 'A')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    await harness.last().answer({ kind: 'retry' })

    const waits: number[] = []
    for (let attempt = 0; attempt < 7; attempt++) {
      const before = harness.calls.length
      let waited = 0
      while (harness.calls.length === before) {
        await vi.advanceTimersByTimeAsync(100)
        waited += 100
      }
      waits.push(waited)
      await harness.last().answer({ kind: 'retry' })
    }

    expect(waits).toEqual([1_000, 2_000, 4_000, 8_000, 16_000, RETRY_MAX_MS, RETRY_MAX_MS])
  })

  test.each([
    [0, RETRY_BASE_MS * 0.8],
    [0.75, RETRY_BASE_MS * 1.1],
  ])(
    'the jitter moves each wait by at most a fifth: random %d waits %d ms',
    async (random, wait) => {
      harness = savedDraft({ random })
      harness.change('title', 'A')
      await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
      await harness.last().answer({ kind: 'retry' })

      await vi.advanceTimersByTimeAsync(wait - 1)
      expect(harness.calls).toHaveLength(1)
      await vi.advanceTimersByTimeAsync(1)
      expect(harness.calls).toHaveLength(2)
    },
  )
})

describe('failures', () => {
  test('a retryable answer keeps retrying until saved', async () => {
    harness = savedDraft()
    harness.change('title', 'A')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    await harness.last().answer({ kind: 'retry' })
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS)
    await harness.last().answer(harness.saved(2))
    expect(harness.queue.getStatus()).toMatchObject({ phase: 'saved', revision: 2, unsaved: false })
  })

  const reasons: StopReason[] = [
    'conflict',
    'signed-out',
    'draft-not-found',
    'draft-published',
    'draft-too-large',
    'request-too-large',
    'draft-body-too-deep',
    'input-too-deep',
    'draft-space-not-found',
    'draft-image-not-usable',
    'draft-limit-reached',
    'draft-body-invalid',
    'bad-input',
  ]

  test.each(reasons)('%s stops the queue and nothing retries it', async (reason) => {
    harness = savedDraft()
    harness.change('title', 'A')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    await harness.last().answer({ kind: 'refused', reason })

    expect(harness.queue.getStatus()).toMatchObject({ phase: 'stopped', reason, unsaved: true })
    // A change of a field that does not resume it, time, and coming online send nothing.
    harness.change('rewardsEnabled', false)
    harness.setOnline(true)
    await vi.advanceTimersByTimeAsync(RETRY_MAX_MS * 4)
    expect(harness.calls).toHaveLength(1)
  })

  test('a conflict keeps the server copy; nothing more is sent', async () => {
    harness = savedDraft()
    harness.change('title', 'A')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    const serverCopy = { revision: 3, title: 'Elsewhere' }
    await harness.last().answer({ kind: 'refused', reason: 'conflict', conflict: serverCopy })

    expect(harness.queue.getStatus()).toMatchObject({ reason: 'conflict', conflict: serverCopy })
    harness.changeBody([paragraph('more')])
    harness.queue.retry()
    await harness.queue.flush()
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(harness.calls).toHaveLength(1)
  })

  test('a retry answered with a conflict stops like any conflict', async () => {
    harness = savedDraft()
    harness.change('title', 'A')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    await harness.last().answer({ kind: 'retry' })
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS)
    await harness.last().answer({ kind: 'refused', reason: 'conflict', conflict: null })

    expect(harness.queue.getStatus()).toMatchObject({ phase: 'stopped', reason: 'conflict' })
    await vi.advanceTimersByTimeAsync(RETRY_MAX_MS * 4)
    expect(harness.calls).toHaveLength(2)
  })

  test('rebase lifts a conflict; the next change is sent on the new base', async () => {
    harness = savedDraft()
    harness.change('title', 'A')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    await harness.last().answer({ kind: 'refused', reason: 'conflict' })

    harness.queue.rebase({
      revision: 3,
      confirmed: { ...NEW_DRAFT_FIELDS, title: 'Elsewhere', body: [paragraph('one')] },
    })
    harness.queue.markChanged()
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expectSent({ baseRevision: 3, changes: { title: 'A' } })
  })

  test('a space that no longer exists resumes when the space changes, not before', async () => {
    harness = savedDraft()
    harness.change('spaceId', 'gone')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    await harness.last().answer({ kind: 'refused', reason: 'draft-space-not-found' })

    harness.change('title', 'Still stopped')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(harness.calls).toHaveLength(1)

    harness.change('spaceId', 'space-2')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(harness.calls).toHaveLength(2)
    expect(harness.last().request.changes).toEqual({ spaceId: 'space-2', title: 'Still stopped' })
    expect(harness.last().request.saveId).not.toBe(harness.calls[0]?.request.saveId)
  })

  test('an image that cannot be used is not resumed by a body change: the server never checks the body', async () => {
    harness = savedDraft()
    harness.change('title', 'A')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    await harness.last().answer({ kind: 'refused', reason: 'draft-image-not-usable' })

    harness.changeBody([paragraph('changed')])
    harness.change('spaceId', 'space-2')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS * 4)
    expect(harness.calls).toHaveLength(1)
    expect(harness.queue.getStatus().reason).toBe('draft-image-not-usable')
  })

  test.each([
    ['a gallery change', 'media', ['m-2']],
    ['a cover change', 'coverAssetId', 'c-2'],
  ] as const)('an image that cannot be used: %s resumes saving', async (_name, field, value) => {
    harness = savedDraft()
    harness.change('title', 'A')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    await harness.last().answer({ kind: 'refused', reason: 'draft-image-not-usable' })

    harness.change('title', 'Still stopped')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS * 4)
    expect(harness.calls).toHaveLength(1)

    harness.change(field, value as never)
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(harness.calls).toHaveLength(2)
    expect(harness.last().request.changes).toMatchObject({ [field]: value, title: 'Still stopped' })
  })

  test('signed out stops; Try again sends a new request with what was refused', async () => {
    harness = savedDraft()
    harness.change('title', 'A')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    await harness.last().answer({ kind: 'refused', reason: 'signed-out' })
    expect(harness.queue.getStatus().reason).toBe('signed-out')

    harness.queue.retry()
    await settle()
    expect(harness.calls).toHaveLength(2)
    expectSent({ baseRevision: 1, changes: { title: 'A' } })
    expect(harness.last().request.saveId).not.toBe(harness.calls[0]?.request.saveId)
  })

  test('Try again on a failed request sends it at once, identical', async () => {
    harness = savedDraft()
    harness.change('title', 'A')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    await harness.last().answer({ kind: 'retry' })
    harness.queue.retry()
    await settle()
    expect(harness.calls).toHaveLength(2)
    expect(harness.last().request).toBe(harness.calls[0]?.request)
  })
})

describe('offline', () => {
  test('nothing is sent while offline; online sends at once', async () => {
    harness = savedDraft()
    harness.setOnline(false)
    harness.change('title', 'A')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(harness.calls).toHaveLength(0)
    expect(harness.queue.getStatus()).toMatchObject({ phase: 'offline', unsaved: true })

    harness.change('title', 'AB')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS * 10)
    expect(harness.calls).toHaveLength(0)

    harness.setOnline(true)
    await settle()
    expect(harness.calls).toHaveLength(1)
    expect(harness.last().request.changes).toEqual({ title: 'AB' })
    expect(harness.onlineListeners).toBe(0)
  })

  test('a failed request waits offline and goes first, identical, when back online', async () => {
    harness = savedDraft()
    harness.change('title', 'A')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    await harness.last().answer({ kind: 'retry' })
    harness.setOnline(false)
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS)
    expect(harness.queue.getStatus().phase).toBe('offline')

    harness.change('title', 'AB')
    harness.setOnline(true)
    await settle()
    expect(harness.calls).toHaveLength(2)
    expect(harness.last().request).toBe(harness.calls[0]?.request)
  })
})

describe('what is sent', () => {
  test('a first save whose copy holds a cover and a gallery sends none; the save after sends them', async () => {
    harness = createHarness()
    harness.change('title', 'With pictures')
    harness.change('coverAssetId', 'c-1')
    harness.change('media', ['m-1', 'm-2'])
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(harness.last().request.changes).toMatchObject({ coverAssetId: null, media: [] })
    await harness.last().answer(harness.saved(1, true))

    // The next save, whatever starts it, sends what they hold.
    harness.queue.markChanged()
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(harness.calls).toHaveLength(2)
    expectSent({ baseRevision: 1, changes: { coverAssetId: 'c-1', media: ['m-1', 'm-2'] } })
  })

  test('a first save sends every saved field on base 0; later saves send only what changed', async () => {
    harness = createHarness()
    harness.change('title', 'New')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(harness.last().request).toEqual({
      id: ID,
      baseRevision: 0,
      saveId: 'save-1',
      changes: {
        type: 'article',
        title: 'New',
        subtitle: '',
        body: [],
        spaceId: null,
        tags: [],
        visibility: 'everyone',
        rewardsEnabled: true,
        // Never an image: the server refuses a first save that names one.
        coverAssetId: null,
        media: [],
      },
    })
    await harness.last().answer(harness.saved(1, true))
    expect(harness.onSaved).toHaveBeenCalledWith(
      expect.objectContaining({ id: ID, revision: 1, created: true, savedAt: new Date(0) }),
    )

    harness.change('subtitle', 'Sub')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expectSent({ baseRevision: 1, changes: { subtitle: 'Sub' } })
  })

  test('a new draft with no text is never sent: type, visibility, rewards and space alone', async () => {
    harness = createHarness()
    harness.change('type', 'post')
    harness.change('visibility', 'space')
    harness.change('rewardsEnabled', false)
    harness.change('spaceId', 'space-1')
    harness.changeBody([paragraph(''), paragraph('')])
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(harness.calls).toHaveLength(0)
    expect(harness.queue.getStatus()).toMatchObject({ phase: 'new', unsaved: false })
  })

  test('a new draft held for its id: nothing before, then one request on base 0', async () => {
    harness = createHarness({ draftId: null })
    harness.change('title', 'A')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS * 5)
    expect(harness.calls).toHaveLength(0)
    expect(harness.queue.getStatus().phase).toBe('waiting')

    harness.queue.setId(ID)
    await vi.advanceTimersByTimeAsync(0)
    expect(harness.calls).toHaveLength(1)
    expectSent({ id: ID, baseRevision: 0 })
    expect(() => harness.queue.setId('another')).toThrow()
  })

  test('no body is read while the session holds a body issue', async () => {
    harness = savedDraft()
    harness.source.body = undefined
    harness.change('title', 'A')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(harness.last().request.changes).toEqual({ title: 'A' })
  })

  test('a body equal but for key order is not sent', async () => {
    harness = savedDraft({
      confirmed: {
        ...NEW_DRAFT_FIELDS,
        title: 'Title',
        body: [{ children: [{ text: 'one' }], type: 'p' }],
      },
    })
    harness.changeBody([paragraph('one')])
    harness.change('title', 'T2')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(harness.last().request.changes).toEqual({ title: 'T2' })
  })

  test('a blob image alone changes nothing that is sent', async () => {
    harness = savedDraft()
    harness.changeBody([
      paragraph('one'),
      { type: 'img', url: 'blob:x/1', children: [{ text: '' }] },
    ])
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(harness.calls).toHaveLength(0)
    expect(harness.queue.getStatus().phase).toBe('saved')
  })
})

describe('what a save confirms', () => {
  /** Changes, waits, answers saved at the next revision, and returns the changes it sent */
  async function saveNow(change: () => void): Promise<SaveChanges> {
    change()
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    const call = harness.last()
    await call.answer(harness.saved(call.request.baseRevision + 1))
    return call.request.changes
  }

  test('a field saved by an earlier request is not sent again', async () => {
    harness = savedDraft()
    expect(await saveNow(() => harness.change('title', 'New'))).toEqual({ title: 'New' })
    expect(await saveNow(() => harness.change('subtitle', 'Sub'))).toEqual({ subtitle: 'Sub' })
    expect(await saveNow(() => harness.change('tags', ['a']))).toEqual({ tags: ['a'] })
  })

  test('a change to an empty or false value is confirmed by its save, and not sent again', async () => {
    harness = createHarness({
      revision: 1,
      confirmed: {
        ...NEW_DRAFT_FIELDS,
        title: 'Title',
        subtitle: 'Sub',
        spaceId: 'space-1',
        tags: ['a'],
        rewardsEnabled: true,
        body: [paragraph('one')],
      },
    })
    expect(
      await saveNow(() => {
        harness.change('title', '')
        harness.change('subtitle', '')
        harness.change('spaceId', null)
        harness.change('tags', [])
        harness.change('rewardsEnabled', false)
      }),
    ).toEqual({ title: '', subtitle: '', spaceId: null, tags: [], rewardsEnabled: false })

    expect(await saveNow(() => harness.change('visibility', 'space'))).toEqual({
      visibility: 'space',
    })
  })

  test('a return to the earlier value is sent', async () => {
    harness = savedDraft()
    expect(await saveNow(() => harness.change('title', ''))).toEqual({ title: '' })
    expect(await saveNow(() => harness.change('title', 'Title'))).toEqual({ title: 'Title' })
    expect(await saveNow(() => harness.changeBody([paragraph('two')]))).toEqual({
      body: [paragraph('two')],
    })
    expect(await saveNow(() => harness.changeBody([paragraph('one')]))).toEqual({
      body: [paragraph('one')],
    })
  })
})

describe('a transport that throws before it returns', () => {
  test('counts as no answer at once, not after the 30 s timeout, and is retried identically', async () => {
    harness = savedDraft()
    const sends: SaveRequest[] = []
    const queue = new DraftSaveQueue({
      draftId: ID,
      revision: 1,
      confirmed: { ...NEW_DRAFT_FIELDS },
      read: () => ({ fields: { ...NEW_DRAFT_FIELDS, title: 'A' }, body: [] }),
      transport: {
        send: (request) => {
          sends.push(request)
          if (sends.length === 1) throw new Error('thrown before a promise')
          return Promise.resolve({
            kind: 'saved',
            id: ID,
            revision: 2,
            created: false,
            savedAt: new Date(0),
          })
        },
      },
      env: {
        isOnline: () => true,
        onOnline: () => () => undefined,
        random: () => 0.5,
        newSaveId: () => 'save',
      },
      bodyLimits: { maxBytes: 1_000, maxDepth: 64 },
      keepaliveMaxBytes: 65_536,
    })

    queue.markChanged('title')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(queue.getStatus().phase).toBe('failed')

    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS)
    expect(sends).toHaveLength(2)
    expect(sends[1]).toBe(sends[0])
    expect(queue.getStatus()).toMatchObject({ phase: 'saved', revision: 2 })
  })
})

describe('switching between article and post', () => {
  // While the type is post, `read().body` is the stored body, the article as last written; the
  // composer's one-paragraph view of it is never read. Only typing in the composer writes the body.
  const article = [
    { type: 'h2', children: [{ text: 'One' }] },
    paragraph('First'),
    { type: 'h2', children: [{ text: 'Two' }] },
    paragraph('Second'),
  ]

  test('to post and back before a save sends nothing', async () => {
    harness = savedDraft({ confirmed: { ...NEW_DRAFT_FIELDS, title: 'Title', body: article } })
    harness.change('type', 'post')
    harness.change('type', 'article')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(harness.calls).toHaveLength(0)
  })

  test('to post and back with saves between sends the type alone, never a body', async () => {
    harness = savedDraft({ confirmed: { ...NEW_DRAFT_FIELDS, title: 'Title', body: article } })
    harness.change('type', 'post')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expectSent({ changes: { type: 'post' } })
    await harness.last().answer(harness.saved(2))

    harness.change('type', 'article')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expectSent({ changes: { type: 'article' } })
  })
})

describe('body limits', () => {
  test('a body over the byte limit is not sent; the stop names it; shortening resumes', async () => {
    harness = savedDraft({ bodyLimits: { maxBytes: 100, maxDepth: 64 } })
    harness.changeBody([paragraph('x'.repeat(200))])
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(harness.calls).toHaveLength(0)
    expect(harness.queue.getStatus()).toMatchObject({ phase: 'stopped', reason: 'draft-too-large' })

    harness.change('title', 'not a fix')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(harness.calls).toHaveLength(0)

    harness.changeBody([paragraph('short')])
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(harness.calls).toHaveLength(1)
    expect(harness.last().request.changes).toEqual({
      title: 'not a fix',
      body: [paragraph('short')],
    })
  })

  test('a body deeper than the limit is not sent; flattening resumes', async () => {
    harness = savedDraft({ bodyLimits: { maxBytes: 10_000, maxDepth: 4 } })
    harness.changeBody([{ type: 'blockquote', children: [paragraph('deep')] }])
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(harness.queue.getStatus()).toMatchObject({ reason: 'draft-body-too-deep' })
    expect(harness.calls).toHaveLength(0)

    harness.changeBody([paragraph('flat')])
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(harness.calls).toHaveLength(1)
  })
})

describe('flush', () => {
  test('nothing pending resolves at once', async () => {
    harness = savedDraft()
    await expect(harness.queue.flush()).resolves.toEqual({ ok: true })
  })

  test('a waiting change goes at once and the flush resolves when it is saved', async () => {
    harness = savedDraft()
    harness.change('title', 'A')
    const flushed = harness.queue.flush()
    await settle()
    expect(harness.calls).toHaveLength(1)
    await harness.last().answer(harness.saved(2))
    await expect(flushed).resolves.toEqual({ ok: true })
  })

  test('with a request in flight, the waiting changes go right after it, then it resolves', async () => {
    harness = savedDraft()
    harness.change('title', 'A')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    harness.change('title', 'AB')
    const flushed = harness.queue.flush()
    let result: unknown
    void flushed.then((value) => (result = value))

    expect(harness.calls).toHaveLength(1)
    await harness.last().answer(harness.saved(2))
    expect(harness.calls).toHaveLength(2)
    expect(result).toBeUndefined()

    await harness.last().answer(harness.saved(3))
    expect(result).toEqual({ ok: true })
  })

  test('a backoff retry goes at once, identical', async () => {
    harness = savedDraft()
    harness.change('title', 'A')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    await harness.last().answer({ kind: 'retry' })
    void harness.queue.flush()
    await settle()
    expect(harness.calls).toHaveLength(2)
    expect(harness.last().request).toBe(harness.calls[0]?.request)
  })

  test('reports a failed attempt, offline, a stop, and its timeout', async () => {
    harness = savedDraft()
    harness.change('title', 'A')
    const failed = harness.queue.flush()
    await settle()
    await harness.last().answer({ kind: 'retry' })
    await expect(failed).resolves.toEqual({ ok: false, reason: 'failed' })

    harness.setOnline(false)
    await expect(harness.queue.flush()).resolves.toEqual({ ok: false, reason: 'offline' })

    harness.setOnline(true)
    await settle()
    await harness.last().answer({ kind: 'refused', reason: 'bad-input' })
    await expect(harness.queue.flush()).resolves.toEqual({
      ok: false,
      reason: 'stopped',
      stop: 'bad-input',
    })

    const slow = savedDraft()
    harness = slow
    slow.change('title', 'A')
    const timedOut = slow.queue.flush({ timeoutMs: 3_000 })
    await vi.advanceTimersByTimeAsync(3_000)
    await expect(timedOut).resolves.toEqual({ ok: false, reason: 'timeout' })
    // The queue keeps going: the request still in flight is answered normally.
    await slow.last().answer(slow.saved(2))
    expect(slow.queue.isSettled()).toBe(true)
  })
})

describe('status', () => {
  test('never reads saved while something is unsaved, across a whole run', async () => {
    harness = savedDraft()
    harness.change('title', 'A')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    harness.change('title', 'AB')
    await harness.last().answer({ kind: 'retry' })
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS)
    await harness.last().answer(harness.saved(2))
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    await harness.last().answer(harness.saved(3))

    expect(harness.statuses.map((status) => status.phase)).toEqual([
      'waiting',
      'saving',
      'failed',
      // The retry going out changes nothing the author sees: still failed until it is answered.
      'waiting',
      'saving',
      'saved',
    ])
    for (const status of harness.statuses) {
      if (status.phase === 'saved') expect(status.unsaved).toBe(false)
      else expect(status.unsaved).toBe(true)
    }
  })
})

describe('the tab record', () => {
  test('a request marks it unsettled; the answer settles it at its revision', async () => {
    harness = savedDraft()
    harness.change('title', 'A')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    // At the revision the request was built on: a copy no newer than it is read again.
    expect(harness.record.get(ID)).toEqual({ revision: 1, unsettled: true })

    await harness.last().answer({ kind: 'retry' })
    expect(harness.record.get(ID)?.unsettled).toBe(true)

    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS)
    await harness.last().answer(harness.saved(2))
    expect(harness.record.get(ID)).toEqual({ revision: 2, unsettled: false })
  })

  test('a refusal settles it without a revision', async () => {
    harness = savedDraft()
    harness.change('title', 'A')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    await harness.last().answer({ kind: 'refused', reason: 'draft-not-found' })
    expect(harness.record.get(ID)).toEqual({ revision: 1, unsettled: false })
  })
})

describe('leaveRisk', () => {
  const big = () => [paragraph('x'.repeat(300))]

  test('nothing unsaved: no risk, whatever was sent before', async () => {
    harness = savedDraft({ keepaliveMaxBytes: 200 })
    expect(harness.queue.leaveRisk()).toBe(false)
    harness.changeBody(big())
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    await harness.last().answer(harness.saved(2))
    expect(harness.queue.leaveRisk()).toBe(false)
  })

  test('a body that grows past the budget is a risk before its request is built', async () => {
    harness = savedDraft({ keepaliveMaxBytes: 200 })
    harness.change('title', 'short')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    await harness.last().answer(harness.saved(2))

    harness.changeBody(big())
    expect(harness.queue.getStatus().phase).toBe('waiting')
    expect(harness.queue.leaveRisk()).toBe(true)
  })

  test('after a large body save, a title change alone is no risk', async () => {
    harness = savedDraft({ keepaliveMaxBytes: 200 })
    harness.changeBody(big())
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    await harness.last().answer(harness.saved(2))

    harness.change('title', 'after')
    expect(harness.queue.leaveRisk()).toBe(false)
  })

  test('a request in flight is measured by its own size', async () => {
    harness = savedDraft({ keepaliveMaxBytes: 200 })
    harness.change('title', 'short')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(harness.queue.leaveRisk()).toBe(false)
    await harness.last().answer(harness.saved(2))

    harness.changeBody(big())
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(harness.queue.leaveRisk()).toBe(true)
  })

  test('in flight with nothing typed since: only the budget decides', async () => {
    harness = savedDraft({ keepaliveMaxBytes: 200 })
    harness.change('title', 'short')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(harness.queue.leaveRisk()).toBe(false)
  })

  test('in flight with something typed since: a risk, until the answer lets the rest go within budget', async () => {
    harness = savedDraft({ keepaliveMaxBytes: 200 })
    harness.change('title', 'short')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    harness.change('subtitle', 'typed meanwhile')
    expect(harness.queue.leaveRisk()).toBe(true)

    await harness.last().answer(harness.saved(2))
    expect(harness.queue.getStatus().phase).toBe('waiting')
    expect(harness.queue.leaveRisk()).toBe(false)
  })

  test('waiting to be retried with something typed since: a risk', async () => {
    harness = savedDraft({ keepaliveMaxBytes: 200 })
    harness.change('title', 'short')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    await harness.last().answer({ kind: 'retry' })
    harness.change('subtitle', 'typed meanwhile')
    expect(harness.queue.leaveRisk()).toBe(true)

    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS)
    expect(harness.queue.getStatus().phase).toBe('failed')
    expect(harness.queue.leaveRisk()).toBe(true)
    await harness.last().answer(harness.saved(2))
    expect(harness.queue.leaveRisk()).toBe(false)
  })

  test('failed, offline and stopped are a risk even for a small change', async () => {
    harness = savedDraft()
    harness.change('title', 'A')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    await harness.last().answer({ kind: 'retry' })
    expect(harness.queue.getStatus().phase).toBe('failed')
    expect(harness.queue.leaveRisk()).toBe(true)

    harness.setOnline(false)
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS)
    expect(harness.queue.getStatus().phase).toBe('offline')
    expect(harness.queue.leaveRisk()).toBe(true)

    harness.setOnline(true)
    await settle()
    await harness.last().answer({ kind: 'refused', reason: 'signed-out' })
    expect(harness.queue.getStatus().phase).toBe('stopped')
    expect(harness.queue.leaveRisk()).toBe(true)
  })

  test('a waiting body over the byte limit is a risk', () => {
    harness = savedDraft({ bodyLimits: { maxBytes: 100, maxDepth: 64 } })
    harness.changeBody(big())
    expect(harness.queue.leaveRisk()).toBe(true)
  })

  test('measuring takes no save id and changes no state', () => {
    harness = savedDraft({ keepaliveMaxBytes: 200 })
    harness.changeBody(big())
    const status = harness.queue.getStatus()
    const notifications = harness.statuses.length

    harness.queue.leaveRisk()
    harness.queue.leaveRisk()

    expect(harness.queue.getStatus()).toBe(status)
    expect(harness.statuses).toHaveLength(notifications)
    expect(harness.calls).toHaveLength(0)
    expect(harness.saveIdsTaken).toBe(0)
  })
})

describe('encodedRequestBytes', () => {
  const measure = (request: SaveRequest) => {
    const body =
      request.changes.body === undefined
        ? undefined
        : {
            json: JSON.stringify(request.changes.body),
            bytes: utf8Length(JSON.stringify(request.changes.body)),
          }
    return encodedRequestBytes(request, body)
  }

  test.each([
    ['no body', { title: 'T' }],
    ['a body alone', { body: [paragraph('é 😀')] }],
    ['a body and fields', { title: 'T', tags: ['a'], body: [paragraph('x')] }],
    ['nothing', {}],
  ])('is the UTF-8 length of the request as sent: %s', (_name, changes) => {
    harness = savedDraft()
    const request: SaveRequest = { id: ID, baseRevision: 12, saveId: ID, changes }
    expect(measure(request)).toBe(utf8Length(JSON.stringify({ json: request })))
  })
})

describe('sendBlocked', () => {
  test('nothing unsaved, or something the queue sends by itself: not blocked', async () => {
    harness = savedDraft()
    expect(harness.queue.sendBlocked()).toBe(false)
    harness.change('title', 'waiting')
    expect(harness.queue.sendBlocked()).toBe(false)
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    // In flight, with a change behind it: it goes after the answer.
    harness.change('title', 'behind')
    expect(harness.queue.sendBlocked()).toBe(false)
  })

  test('failed: blocked', async () => {
    harness = savedDraft()
    harness.change('title', 'one')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    await harness.last().answer({ kind: 'retry' })
    expect(harness.queue.getStatus().phase).toBe('failed')
    expect(harness.queue.sendBlocked()).toBe(true)
  })

  test('offline: blocked', async () => {
    harness = savedDraft()
    harness.setOnline(false)
    harness.change('title', 'offline')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(harness.queue.getStatus().phase).toBe('offline')
    expect(harness.queue.sendBlocked()).toBe(true)
  })

  test('stopped: blocked', async () => {
    harness = savedDraft()
    harness.change('title', 'refused')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    await harness.last().answer({ kind: 'refused', reason: 'draft-not-found' })
    expect(harness.queue.sendBlocked()).toBe(true)
  })

  test('a request that would stop, before it is built: blocked', () => {
    harness = savedDraft({ bodyLimits: { maxBytes: 50, maxDepth: 64 } })
    harness.changeBody([paragraph('x'.repeat(100))])
    expect(harness.queue.getStatus().phase).toBe('waiting')
    expect(harness.queue.sendBlocked()).toBe(true)
  })
})

describe('pendingBytes', () => {
  test('0 with nothing unsaved; the request it would build; then the one in flight', async () => {
    harness = savedDraft()
    expect(harness.queue.pendingBytes()).toBe(0)

    harness.change('title', 'measured')
    const before = harness.queue.pendingBytes()
    expect(before).toBeGreaterThan(0)

    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(harness.queue.pendingBytes()).toBe(
      encodedRequestBytes(harness.last().request, undefined),
    )

    await harness.last().answer(harness.saved(2))
    expect(harness.queue.pendingBytes()).toBe(0)
  })

  test('a request that would stop counts nothing: leaveRisk says it on its own', () => {
    harness = savedDraft({ bodyLimits: { maxBytes: 50, maxDepth: 64 } })
    harness.changeBody([paragraph('x'.repeat(100))])
    expect(harness.queue.pendingBytes()).toBe(0)
    expect(harness.queue.leaveRisk()).toBe(true)
  })
})

describe('dispose', () => {
  test('no timer fires again, no listener is told, and waiting flushes are answered', async () => {
    harness = savedDraft()
    harness.change('title', 'one')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    await harness.last().answer({ kind: 'retry' })
    // The flush sends the retry at once and waits for its answer.
    const flushed = harness.queue.flush()
    expect(harness.calls).toHaveLength(2)
    const told = harness.statuses.length

    harness.queue.dispose()

    // Dropped with the change unsaved: it will never be sent, and the flush says so.
    await expect(flushed).resolves.toEqual({ ok: false, reason: 'disposed' })
    await harness.last().answer({ kind: 'retry' })
    await vi.advanceTimersByTimeAsync(10 * RETRY_MAX_MS)
    harness.change('title', 'two')
    await vi.advanceTimersByTimeAsync(SAVE_MAX_WAIT_MS)
    expect(harness.calls).toHaveLength(2)
    expect(harness.statuses).toHaveLength(told)
  })

  test('a request in flight still settles the tab record when it is answered', async () => {
    harness = savedDraft()
    harness.change('title', 'one')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(harness.record.get(ID)?.unsettled).toBe(true)

    harness.queue.dispose()
    await harness.last().answer(harness.saved(2))

    expect(harness.record.get(ID)).toEqual({ revision: 2, unsettled: false })
  })

  test('a change after dispose arms no timer and sends nothing', async () => {
    harness = savedDraft()
    harness.queue.dispose()
    harness.change('title', 'after')
    expect(vi.getTimerCount()).toBe(0)
    await vi.advanceTimersByTimeAsync(SAVE_MAX_WAIT_MS)
    expect(harness.calls).toHaveLength(0)
  })

  test('a failed answer after dispose schedules no retry', async () => {
    harness = savedDraft()
    harness.change('title', 'one')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    harness.queue.dispose()
    await harness.last().answer({ kind: 'retry' })
    expect(vi.getTimerCount()).toBe(0)
  })

  test('a flush after dispose sends nothing', async () => {
    harness = savedDraft()
    harness.change('title', 'one')
    harness.queue.dispose()
    await harness.queue.flush()
    expect(harness.calls).toHaveLength(0)
  })

  test('a flush after dispose while offline listens for nothing', async () => {
    harness = savedDraft()
    harness.change('title', 'one')
    harness.queue.dispose()
    harness.setOnline(false)
    await harness.queue.flush()
    expect(harness.onlineListeners).toBe(0)
  })
})

describe('after a recovery', () => {
  test('the next failure waits the first interval again, not the doubled one', async () => {
    harness = savedDraft()
    harness.change('title', 'A')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    await harness.last().answer({ kind: 'retry' })
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS)
    await harness.last().answer({ kind: 'retry' })
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS * 2)
    expect(harness.calls).toHaveLength(3)
    await harness.last().answer(harness.saved(2))

    harness.change('title', 'B')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(harness.calls).toHaveLength(4)
    await harness.last().answer({ kind: 'retry' })
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS)
    expect(harness.calls).toHaveLength(5)
  })
})

describe('a dropped queue', () => {
  test('a flush after dispose sends nothing and says the change will not be sent', async () => {
    harness = savedDraft()
    harness.change('title', 'A')
    harness.queue.dispose()
    await expect(harness.queue.flush()).resolves.toEqual({ ok: false, reason: 'disposed' })
    await vi.advanceTimersByTimeAsync(SAVE_MAX_WAIT_MS)
    expect(harness.calls).toHaveLength(0)
  })

  test('with nothing unsaved, a flush after dispose is ok', async () => {
    harness = savedDraft()
    harness.queue.dispose()
    await expect(harness.queue.flush()).resolves.toEqual({ ok: true })
  })
})

describe('pause', () => {
  test('sends nothing until resume: not the due change, not a retry, not a flush', async () => {
    harness = savedDraft()
    harness.change('title', 'A')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    await harness.last().answer({ kind: 'retry' })
    harness.queue.pause()
    harness.change('subtitle', 'B')

    await vi.advanceTimersByTimeAsync(SAVE_MAX_WAIT_MS)
    await expect(harness.queue.flush()).resolves.toEqual({ ok: false, reason: 'paused' })
    expect(harness.calls).toHaveLength(1)
    expect(harness.queue.getStatus().unsaved).toBe(true)

    harness.queue.resume()
    await settle()
    // The request to retry goes first, unchanged; the change made meanwhile follows it.
    expect(harness.calls).toHaveLength(2)
    expect(harness.calls[1]?.sent).toEqual(harness.calls[0]?.sent)
    await harness.last().answer(harness.saved(2))
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(harness.calls).toHaveLength(3)
    expect(harness.last().sent.changes).toMatchObject({ subtitle: 'B' })
  })

  test('whenIdle waits for the request in flight, and resolves at once when there is none', async () => {
    harness = savedDraft()
    await harness.queue.whenIdle()
    harness.change('title', 'A')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    harness.queue.pause()
    let idle = false
    void harness.queue.whenIdle().then(() => {
      idle = true
    })
    await settle()
    expect(idle).toBe(false)
    await harness.last().answer(harness.saved(2))
    expect(idle).toBe(true)
  })

  test('a request never answered: idle once it times out, and its retry is not sent while paused', async () => {
    harness = savedDraft()
    harness.change('title', 'A')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    harness.queue.pause()
    let idle = false
    void harness.queue.whenIdle().then(() => {
      idle = true
    })
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS)
    expect(idle).toBe(true)
    await vi.advanceTimersByTimeAsync(RETRY_MAX_MS * 4)
    expect(harness.calls).toHaveLength(1)
  })
})

describe('a retry in flight', () => {
  async function failedThenRetrying() {
    harness = savedDraft()
    harness.change('title', 'A')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    await harness.last().answer({ kind: 'retry' })
    expect(harness.queue.getStatus().phase).toBe('failed')
    // The backoff sends the retry; it hangs.
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS)
    expect(harness.calls).toHaveLength(2)
  }

  test('is still failed for everything: the status, the trouble, and both leave checks', async () => {
    await failedThenRetrying()
    expect(harness.queue.getStatus()).toMatchObject({ phase: 'failed', trouble: 'failed' })
    expect(harness.queue.sendBlocked()).toBe(true)
    expect(harness.queue.leaveRisk()).toBe(true)
  })

  test('the attempt succeeding clears it', async () => {
    await failedThenRetrying()
    await harness.last().answer(harness.saved(2))
    const status = harness.queue.getStatus()
    expect(status.phase).toBe('saved')
    expect(status.trouble).toBeUndefined()
    expect(harness.queue.sendBlocked()).toBe(false)
    expect(harness.queue.leaveRisk()).toBe(false)
  })

  test('a flush during the attempt resolves with its outcome, either way', async () => {
    await failedThenRetrying()
    const failing = harness.queue.flush()
    await harness.last().answer({ kind: 'retry' })
    await expect(failing).resolves.toEqual({ ok: false, reason: 'failed' })

    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS * 2)
    const saving = harness.queue.flush()
    await harness.last().answer(harness.saved(2))
    await expect(saving).resolves.toEqual({ ok: true })
  })

  test('the first attempt, before any failure, is saving', async () => {
    harness = savedDraft()
    harness.change('title', 'A')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(harness.queue.sendBlocked()).toBe(false)
  })
})

describe('trouble ends when nothing is unsaved', () => {
  async function offlineThenReverted() {
    harness = savedDraft()
    harness.setOnline(false)
    harness.change('title', 'TitleX')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(harness.queue.getStatus()).toMatchObject({ phase: 'offline', trouble: 'offline' })
    harness.change('title', 'Title')
    harness.setOnline(true)
    await settle()
  }

  test('offline, the change reverted, online: saved, no trouble, nothing sent', async () => {
    await offlineThenReverted()
    expect(harness.calls).toHaveLength(0)
    const status = harness.queue.getStatus()
    expect(status).toMatchObject({ phase: 'saved', unsaved: false })
    expect(status.trouble).toBeUndefined()
  })

  test('the next attempt after it is an ordinary one: saving, and leaving does not ask', async () => {
    await offlineThenReverted()
    harness.change('title', 'Title, edited')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(harness.calls).toHaveLength(1)
    expect(harness.queue.getStatus().trouble).toBeUndefined()
    expect(harness.queue.sendBlocked()).toBe(false)
    expect(harness.queue.leaveRisk()).toBe(false)
  })

  test('a failure after it is trouble again', async () => {
    await offlineThenReverted()
    harness.change('title', 'Title, edited')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    await harness.last().answer({ kind: 'retry' })
    expect(harness.queue.getStatus()).toMatchObject({ phase: 'failed', trouble: 'failed' })
  })

  test('a failed save whose change is reverted keeps its identical retry, and the trouble', async () => {
    harness = savedDraft()
    harness.change('title', 'TitleX')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    await harness.last().answer({ kind: 'retry' })
    harness.change('title', 'Title')
    // The request may have been applied: it goes again as it was, so the draft is not clean yet.
    expect(harness.queue.getStatus()).toMatchObject({ phase: 'failed', trouble: 'failed' })
  })
})

describe('a manual queue (#72): only flush sends', () => {
  /** Far past every delay and backoff the ordinary queue has */
  const longAfter = () => vi.advanceTimersByTimeAsync(SAVE_MAX_WAIT_MS + RETRY_MAX_MS * 4)

  test('a change sends nothing, at any time; a flush sends it', async () => {
    harness = savedDraft({ manual: true })
    harness.change('title', 'Changed')
    await longAfter()
    expect(harness.calls).toHaveLength(0)

    void harness.queue.flush()
    await settle()
    expect(harness.calls).toHaveLength(1)
    expectSent({ baseRevision: 1, changes: { title: 'Changed' } })
  })

  test('a request with no answer is not sent again until the next flush, as the same request', async () => {
    harness = savedDraft({ manual: true })
    harness.change('title', 'Changed')
    const first = harness.queue.flush()
    await settle()
    await harness.last().answer({ kind: 'retry' })
    await expect(first).resolves.toEqual({ ok: false, reason: 'failed' })

    await longAfter()
    expect(harness.calls).toHaveLength(1)

    void harness.queue.flush()
    await settle()
    expect(harness.calls).toHaveLength(2)
    expect(harness.calls[1]?.request).toEqual(harness.calls[0]?.request)
  })

  test('a request that never answers ends at its own timeout, and nothing is sent after it', async () => {
    harness = savedDraft({ manual: true })
    harness.change('title', 'Changed')
    const first = harness.queue.flush()
    await settle()

    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS)
    await expect(first).resolves.toEqual({ ok: false, reason: 'failed' })
    await longAfter()
    expect(harness.calls).toHaveLength(1)
  })

  test('back online sends nothing; the next flush sends', async () => {
    harness = savedDraft({ manual: true })
    harness.setOnline(false)
    harness.change('title', 'Changed')
    await expect(harness.queue.flush()).resolves.toEqual({ ok: false, reason: 'offline' })
    expect(harness.onlineListeners).toBe(0)

    harness.setOnline(true)
    await longAfter()
    expect(harness.calls).toHaveLength(0)

    const again = harness.queue.flush()
    await settle()
    expect(harness.calls).toHaveLength(1)
    await harness.last().answer(harness.saved(2))
    await expect(again).resolves.toEqual({ ok: true })
  })
})

describe('a request an earlier page sent (the recovery copy, #73)', () => {
  const earlier: SaveRequest = Object.freeze({
    id: ID,
    baseRevision: 1,
    saveId: 'save-of-the-dead-page',
    changes: Object.freeze({ title: 'Sent before the reload' }),
  })

  test('is what the queue holds as pending until it is answered', async () => {
    harness = savedDraft({ resend: earlier })
    expect(harness.queue.pendingRequest).toBe(earlier)
    expect(harness.calls).toHaveLength(0)

    void harness.queue.flush()
    expect(harness.last().request).toBe(earlier)
    expect(harness.queue.pendingRequest).toBe(earlier)
    await harness.last().answer(harness.saved(2))
    expect(harness.queue.pendingRequest).toBeNull()
  })

  test('is sent first, the same object with its save id, then the rest on what it confirmed', async () => {
    harness = savedDraft({ resend: earlier })
    harness.change('title', 'Sent before the reload')
    harness.changeBody([paragraph('typed after it')])

    const flushed = harness.queue.flush()
    expect(harness.calls).toHaveLength(1)
    expectSent({ saveId: 'save-of-the-dead-page', baseRevision: 1 })
    // Answered as saved whether it landed now or had landed before the reload (a repeated save id).
    await harness.last().answer(harness.saved(2))

    expect(harness.calls).toHaveLength(2)
    expectSent({ baseRevision: 2, changes: { body: [paragraph('typed after it')] } })
    await harness.last().answer(harness.saved(3))
    expect(await flushed).toEqual({ ok: true })
  })

  test('answered as a conflict: the queue stops with the server copy and sends nothing more', async () => {
    harness = savedDraft({ resend: earlier })
    harness.change('subtitle', 'more')
    void harness.queue.flush()
    await harness.last().answer({ kind: 'refused', reason: 'conflict', conflict: { revision: 5 } })

    expect(harness.queue.getStatus()).toMatchObject({
      phase: 'stopped',
      reason: 'conflict',
      conflict: { revision: 5 },
    })
    expect(harness.calls).toHaveLength(1)
  })
})
