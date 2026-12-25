import { TRPCClientError } from '@trpc/client'

import { afterEach, describe, expect, test, vi } from 'vitest'

import type { Draft } from '@/compositions/editor/TextEditorProvider'
import type { StopReason } from '@/compositions/editor/draft-save-queue'
import { type SessionFlushResult, initialDraft } from '@/compositions/editor/draft-store'

import {
  PUBLISH_FLUSH_RETRIES,
  PUBLISH_FLUSH_TIMEOUT_MS,
  PUBLISH_REQUEST_TIMEOUT_MS,
  PUBLISH_UPLOADS_TIMEOUT_MS,
  type PublishAnswer,
  type PublishDeps,
  runPublish,
} from './run-publish'

const ID = '01JF000000000000000000000A'
const ANSWER: PublishAnswer = {
  status: 'published',
  post: { id: '01JFPOST00000000000000000A', type: 'post', slug: null },
  username: 'ada',
}

const refusal = (data: Record<string, unknown>) =>
  TRPCClientError.from({ error: { message: 'refused', code: -32600, data } })

/** A runner's dependencies, each recording what it was asked; override any of them. */
function setup(overrides: Partial<PublishDeps> = {}, draft: Partial<Draft> = {}) {
  const log: string[] = []
  const held = {
    draft: { ...initialDraft, type: 'post' as const, body: 'x', ...draft },
    revision: 4,
  }
  let locked = false
  const paused = {
    resume: vi.fn(() => log.push('resume')),
    drop: vi.fn(() => log.push('drop')),
    hasUnsavedChanges: vi.fn(() => false),
  }
  const flush = vi.fn((): Promise<SessionFlushResult> => {
    log.push('flush')
    return Promise.resolve({ ok: true, id: ID, revision: held.revision })
  })
  const deps: PublishDeps = {
    session: {
      draftRef: {
        get current() {
          return held.draft
        },
      },
      getSnapshot: () => ({ draftId: ID, revision: held.revision }),
      flush,
    },
    lock: () => {
      log.push('lock')
      if (locked) return false
      locked = true
      return true
    },
    unlock: () => {
      log.push('unlock')
      locked = false
    },
    localProblems: () => [],
    uploads: {
      settle: vi.fn(() => {
        log.push('settle')
        return Promise.resolve({ failed: 0, fields: [] })
      }),
    },
    pauseSaving: vi.fn(() => {
      log.push('pause')
      return Promise.resolve(paused)
    }),
    send: vi.fn((input: { draftId: string; revision: number }) => {
      log.push(`send ${input.draftId} ${input.revision}`)
      return Promise.resolve(ANSWER)
    }),
    published: vi.fn(() => log.push('published')),
    ...overrides,
  }
  return { deps, log, paused, flush, held, isLocked: () => locked }
}

test('in order: the lock, the check, the uploads, the last save, the pause, then the request', async () => {
  const { deps, log, isLocked } = setup()

  const outcome = await runPublish(deps)

  expect(outcome).toEqual({ kind: 'published', draftId: ID, answer: ANSWER })
  expect(log).toEqual(['lock', 'settle', 'flush', 'pause', `send ${ID} 4`, 'drop', 'published'])
  // A publish that succeeded keeps the lock: the page leaves for the post first.
  expect(isLocked()).toBe(true)
})

test('the recovery copy is removed before the page is told of the post (#73)', async () => {
  let removed: () => void = () => undefined
  const { deps, log } = setup({
    copyRemoved: vi.fn(
      () =>
        new Promise<void>((resolve) => {
          removed = () => {
            log.push('copy removed')
            resolve()
          }
        }),
    ),
  })

  const running = runPublish(deps)
  await vi.waitFor(() => {
    expect(log).toContain('drop')
  })
  expect(log).not.toContain('published')
  removed()
  await running
  expect(log.slice(-3)).toEqual(['drop', 'copy removed', 'published'])
})

test('the last save waits its own timeout', async () => {
  const { deps, flush } = setup()
  await runPublish(deps)
  expect(flush).toHaveBeenCalledWith({ timeoutMs: PUBLISH_FLUSH_TIMEOUT_MS })
})

test('the request is at the revision the session holds after the pause', async () => {
  const { deps, log, held } = setup({
    pauseSaving: () => {
      // A save that was in flight is answered while the pause waits.
      held.revision = 6
      return Promise.resolve({
        resume: () => undefined,
        drop: () => undefined,
        hasUnsavedChanges: () => false,
      })
    },
  })

  await runPublish(deps)

  expect(log).toContain(`send ${ID} 6`)
})

test('a second publish while one is in progress is busy, and sends nothing', async () => {
  const { deps, log } = setup()
  const first = runPublish(deps)
  const second = runPublish(deps)

  expect(await second).toEqual({ kind: 'busy' })
  await first
  expect(log.filter((line) => line.startsWith('send'))).toHaveLength(1)
})

test('the local check refuses with no save and no request, and lets go', async () => {
  const problems = [{ field: 'title', reason: 'title-missing' }] as const
  const { deps, log, isLocked } = setup({ localProblems: () => [...problems] })

  expect(await runPublish(deps)).toEqual({ kind: 'refused', problems, local: true })
  expect(log).toEqual(['lock', 'unlock'])
  expect(isLocked()).toBe(false)
})

test('a failed upload stops before the save, and says where it is', async () => {
  const { deps, log } = setup({
    uploads: { settle: () => Promise.resolve({ failed: 3, fields: ['body', 'cover'] }) },
  })
  expect(await runPublish(deps)).toEqual({
    kind: 'upload-failed',
    failed: 3,
    fields: ['body', 'cover'],
  })
  expect(log).toEqual(['lock', 'unlock'])
})

describe('the bounded waits', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  test('uploads that do not settle: the wait ends at its bound, the signal aborts, the lock goes', async () => {
    vi.useFakeTimers()
    const seen: { signal?: AbortSignal } = {}
    // An uploads value that never settles and ignores its signal: the bound holds anyway.
    const { deps, log, isLocked } = setup({
      uploads: {
        settle: (_id, signal) => {
          seen.signal = signal
          return new Promise(() => undefined)
        },
      },
    })
    const run = runPublish(deps)

    await vi.advanceTimersByTimeAsync(PUBLISH_UPLOADS_TIMEOUT_MS - 1)
    expect(seen.signal?.aborted).toBe(false)
    expect(isLocked()).toBe(true)
    await vi.advanceTimersByTimeAsync(1)

    expect(await run).toEqual({ kind: 'uploads-pending' })
    expect(seen.signal?.aborted).toBe(true)
    expect(log).toEqual(['lock', 'unlock'])
    expect(isLocked()).toBe(false)
  })

  test('a publish request with no answer ends as no answer at its timeout: saving resumes, the lock goes', async () => {
    vi.useFakeTimers()
    // A request that never answers, and never looks at its signal.
    const { deps, log, isLocked } = setup({ send: () => new Promise(() => undefined) })
    const run = runPublish(deps)

    await vi.advanceTimersByTimeAsync(PUBLISH_REQUEST_TIMEOUT_MS - 1)
    expect(log).not.toContain('resume')
    expect(isLocked()).toBe(true)
    await vi.advanceTimersByTimeAsync(1)

    expect(await run).toEqual({ kind: 'no-answer' })
    expect(log.slice(-2)).toEqual(['resume', 'unlock'])
    expect(isLocked()).toBe(false)
  })

  test('the request is given a signal that aborts at the timeout', async () => {
    vi.useFakeTimers()
    const seen: { signal?: AbortSignal } = {}
    const { deps } = setup({
      send: (_input, signal) => {
        seen.signal = signal
        return new Promise(() => undefined)
      },
    })
    const run = runPublish(deps)
    await vi.advanceTimersByTimeAsync(PUBLISH_REQUEST_TIMEOUT_MS)
    await run
    expect(seen.signal?.aborted).toBe(true)
  })
})

describe('every answer of the last save that is not "saved" has its own outcome', () => {
  const STOPS: StopReason[] = [
    'conflict',
    'signed-out',
    'bad-input',
    'draft-body-invalid',
    'draft-body-too-deep',
    'draft-image-not-usable',
    'draft-limit-reached',
    'draft-not-found',
    'draft-published',
    'draft-space-not-found',
    'draft-too-large',
    'input-too-deep',
    'request-too-large',
  ]

  test.for(STOPS)('stopped by %s', async (stop) => {
    const { deps, log, isLocked } = setup({
      session: {
        ...setup().deps.session,
        flush: () => Promise.resolve({ ok: false, reason: 'stopped', stop }),
      },
    })
    expect(await runPublish(deps)).toEqual({ kind: 'not-saved', why: 'stopped', stop })
    expect(log).not.toContain('pause')
    expect(isLocked()).toBe(false)
  })

  test.for(['failed', 'offline', 'timeout', 'paused', 'disposed'] as const)(
    '%s',
    async (reason) => {
      const { deps, isLocked } = setup({
        session: { ...setup().deps.session, flush: () => Promise.resolve({ ok: false, reason }) },
      })
      expect(await runPublish(deps)).toEqual({ kind: 'not-saved', why: reason })
      expect(isLocked()).toBe(false)
    },
  )
})

test('a new draft with nothing saved has nothing to publish; nothing is created for it', async () => {
  const { deps, log } = setup({
    session: {
      ...setup().deps.session,
      flush: () => Promise.resolve({ ok: true, id: null, revision: 0 }),
    },
  })
  expect(await runPublish(deps)).toEqual({ kind: 'nothing' })
  expect(log).toEqual(['lock', 'settle', 'unlock'])
})

test('changes the pause still finds are saved first: saving resumes for one more flush', async () => {
  const { deps, log, paused } = setup()
  paused.hasUnsavedChanges.mockReturnValueOnce(true).mockReturnValue(false)

  expect((await runPublish(deps)).kind).toBe('published')
  expect(log).toEqual([
    'lock',
    'settle',
    'flush',
    'pause',
    'resume',
    'flush',
    'pause',
    `send ${ID} 4`,
    'drop',
    'published',
  ])
})

test(`after ${PUBLISH_FLUSH_RETRIES} more flushes with changes still unsaved, nothing is published`, async () => {
  const { deps, log, paused, isLocked } = setup()
  paused.hasUnsavedChanges.mockReturnValue(true)

  expect(await runPublish(deps)).toEqual({ kind: 'not-saved', why: 'still-unsaved' })
  expect(log.filter((line) => line === 'flush')).toHaveLength(1 + PUBLISH_FLUSH_RETRIES)
  expect(log.some((line) => line.startsWith('send'))).toBe(false)
  // Saving is never left paused.
  expect(log.at(-2)).toBe('resume')
  expect(isLocked()).toBe(false)
})

describe('what the server answers', () => {
  const problems = [{ field: 'space', reason: 'space-not-found' }]

  test.for([
    [
      'a refusal, with its problems',
      refusal({ reason: 'post-not-publishable', problems }),
      { kind: 'refused', problems, local: false },
    ],
    ['a conflict', refusal({ reason: 'publish-conflict' }), { kind: 'conflict' }],
    ['signed out', refusal({ code: 'UNAUTHORIZED', httpStatus: 401 }), { kind: 'signed-out' }],
    [
      'a server error',
      refusal({ code: 'INTERNAL_SERVER_ERROR', httpStatus: 500 }),
      { kind: 'no-answer' },
    ],
    ['no answer at all', new TypeError('Failed to fetch'), { kind: 'no-answer' }],
    [
      'a timeout',
      new DOMException('The operation timed out.', 'TimeoutError'),
      { kind: 'no-answer' },
    ],
  ] as const)('%s: saving resumes, the lock is let go', async ([, error, outcome]) => {
    const { deps, log, isLocked } = setup({ send: async () => Promise.reject(error) })

    expect(await runPublish(deps)).toEqual(outcome)
    expect(log.slice(-2)).toEqual(['resume', 'unlock'])
    expect(isLocked()).toBe(false)
  })

  test('the draft is gone: its sessions are dropped, nothing resumes', async () => {
    const { deps, log } = setup({
      send: async () => Promise.reject(refusal({ reason: 'draft-not-found' })),
    })

    expect(await runPublish(deps)).toEqual({ kind: 'not-found' })
    expect(log.slice(-2)).toEqual(['drop', 'unlock'])
    expect(log).not.toContain('resume')
  })
})

test('a success that arrives after the page has gone still drops the draft', async () => {
  // The runner holds no page: the answer is taken whether or not anything still shows it.
  const pending: { answer?: (value: PublishAnswer) => void } = {}
  const { deps, log } = setup({
    send: () =>
      new Promise((resolve) => {
        pending.answer = resolve
      }),
  })
  const run = runPublish(deps)
  await vi.waitFor(() => expect(pending.answer).toBeDefined())
  expect(log).not.toContain('drop')

  pending.answer?.(ANSWER)

  expect((await run).kind).toBe('published')
  expect(log.slice(-2)).toEqual(['drop', 'published'])
})
