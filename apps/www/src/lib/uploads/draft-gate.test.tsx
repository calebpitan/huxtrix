import { ERROR_REASONS } from '@hux/trpc'

import { describe, expect, test, vi } from 'vitest'

import {
  type DraftSessionLike,
  type DraftSessionSavePhase,
  type DraftSessionStopReason,
  STOP_BY_REASON,
  WAIT_BY_PHASE,
  draftGateOf,
  storedDraftGate,
} from './draft-gate'
import { WAIT_OUTCOMES } from './outcomes'

function fakeSession() {
  const listeners = new Set<() => void>()
  let snapshot: ReturnType<DraftSessionLike['getSnapshot']> = {
    draftId: null,
    revision: 0,
    save: null,
  }
  const ensureStored = vi.fn<DraftSessionLike['ensureStored']>(() => new Promise(() => undefined))
  const session: DraftSessionLike = {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      // One entry per call, so two subscriptions of the same function count twice
      const entry = () => listener()
      listeners.add(entry)
      return () => listeners.delete(entry)
    },
    ensureStored,
  }
  const set = (next: typeof snapshot) => {
    snapshot = next
    for (const listener of [...listeners]) listener()
  }
  return { session, set, ensureStored, listeners }
}

class DraftNotStoredError extends Error {
  override readonly name = 'DraftNotStoredError'
  constructor(readonly reason: string) {
    super(`The draft is not stored: ${reason}`)
  }
}

describe('the tables', () => {
  test('every save phase but stopped has a line', () => {
    const phases: DraftSessionSavePhase[] = [
      'new',
      'saved',
      'waiting',
      'saving',
      'failed',
      'offline',
    ]
    expect(Object.keys(WAIT_BY_PHASE).sort()).toEqual(phases.sort())
  })

  test('every stop reason, the server draft reasons included, has a line that exists', () => {
    const fromServer = ERROR_REASONS.filter(
      (reason) =>
        reason.startsWith('draft-') ||
        reason === 'input-too-deep' ||
        reason === 'request-too-large',
    )
    for (const reason of [
      ...fromServer,
      'conflict',
      'signed-out',
      'bad-input',
      'not-openable',
      'saving-off',
    ]) {
      expect(Object.prototype.hasOwnProperty.call(STOP_BY_REASON, reason), reason).toBe(true)
      expect(WAIT_OUTCOMES[STOP_BY_REASON[reason as DraftSessionStopReason]]).toBeDefined()
    }
  })
})

// The lines a reader relies on, written out here rather than read from the tables they check.
const WAIT_FOR_PHASE = [
  ['new', { kind: 'saving' }],
  ['waiting', { kind: 'saving' }],
  ['saving', { kind: 'saving' }],
  ['saved', { kind: 'saving' }],
  ['failed', { kind: 'retrying' }],
  ['offline', { kind: 'offline' }],
] as const

const REFUSAL_FOR_STOP = [
  ['draft-limit-reached', 'draft-limit-reached'],
  ['signed-out', 'signed-out'],
  ['draft-too-large', 'draft-too-large'],
  ['request-too-large', 'draft-too-large'],
  ['draft-body-invalid', 'draft-body-invalid'],
  ['draft-body-too-deep', 'draft-body-invalid'],
  ['input-too-deep', 'draft-body-invalid'],
  ['bad-input', 'draft-body-invalid'],
  ['draft-image-not-usable', 'failed'],
  ['draft-not-found', 'failed'],
  ['draft-published', 'failed'],
  ['draft-space-not-found', 'failed'],
  ['conflict', 'failed'],
] as const

const REFUSAL_FOR_NOT_STORED = [
  ...REFUSAL_FOR_STOP,
  ['not-openable', 'draft-body-invalid'],
  ['saving-off', 'failed'],
] as const

describe('each line, through the gate', () => {
  test.for(WAIT_FOR_PHASE)('the phase %s shows %o', ([phase, wait]) => {
    const fake = fakeSession()
    fake.set({ draftId: null, revision: 0, save: { phase } })
    expect(draftGateOf(fake.session).wait).toEqual(wait)
  })

  test('no save yet shows saving', () => {
    expect(draftGateOf(fakeSession().session).wait).toEqual({ kind: 'saving' })
  })

  test.for(REFUSAL_FOR_STOP)('a save stopped for %s shows %s', ([reason, refusal]) => {
    const fake = fakeSession()
    fake.set({ draftId: null, revision: 0, save: { phase: 'stopped', reason } })
    expect(draftGateOf(fake.session).wait).toEqual({ kind: 'stopped', reason: refusal })
  })

  test.for(REFUSAL_FOR_NOT_STORED)(
    'ensureStored refused with %s shows %s',
    async ([reason, refusal]) => {
      const fake = fakeSession()
      fake.ensureStored.mockImplementationOnce(() =>
        Promise.reject(new DraftNotStoredError(reason)),
      )
      const gate = draftGateOf(fake.session)
      gate.ensureStored()
      await Promise.resolve()
      await Promise.resolve()
      expect(gate.wait).toEqual({ kind: 'stopped', reason: refusal })
    },
  )

  test('a refusal with a reason this side does not know shows failed', async () => {
    const fake = fakeSession()
    fake.ensureStored.mockImplementationOnce(() =>
      Promise.reject(new DraftNotStoredError('toString')),
    )
    const gate = draftGateOf(fake.session)
    gate.ensureStored()
    await Promise.resolve()
    await Promise.resolve()
    expect(gate.wait).toEqual({ kind: 'stopped', reason: 'failed' })
  })

  test('the pinned lists cover every phase and reason the tables have', () => {
    expect(WAIT_FOR_PHASE.map(([phase]) => phase).sort()).toEqual(Object.keys(WAIT_BY_PHASE).sort())
    expect(REFUSAL_FOR_NOT_STORED.map(([reason]) => reason).sort()).toEqual(
      Object.keys(STOP_BY_REASON).sort(),
    )
  })
})

describe('draftGateOf', () => {
  test('follows the first save, and gives the id once it is answered', () => {
    const fake = fakeSession()
    const gate = draftGateOf(fake.session)
    const heard = vi.fn()
    gate.subscribe(heard)
    expect(gate.draftId).toBeNull()
    expect(gate.wait).toEqual({ kind: 'saving' })

    fake.set({ draftId: null, revision: 0, save: { phase: 'failed' } })
    expect(gate.wait).toEqual({ kind: 'retrying' })
    fake.set({ draftId: null, revision: 0, save: { phase: 'offline' } })
    expect(gate.wait).toEqual({ kind: 'offline' })
    fake.set({
      draftId: null,
      revision: 0,
      save: { phase: 'stopped', reason: 'draft-limit-reached' },
    })
    expect(gate.wait).toEqual({ kind: 'stopped', reason: 'draft-limit-reached' })
    fake.set({
      draftId: null,
      revision: 0,
      save: { phase: 'stopped', reason: 'request-too-large' },
    })
    expect(gate.wait).toEqual({ kind: 'stopped', reason: 'draft-too-large' })

    // An id the server has not answered for yet is no stored draft.
    fake.set({ draftId: 'DRAFT1', revision: 0, save: { phase: 'saving' } })
    expect(gate.draftId).toBeNull()
    fake.set({ draftId: 'DRAFT1', revision: 1, save: { phase: 'saved' } })
    expect(gate.draftId).toBe('DRAFT1')
    expect(heard).toHaveBeenCalledTimes(6)
  })

  test('a refusal of ensureStored shows as its stop, until Retry asks again', async () => {
    const fake = fakeSession()
    fake.ensureStored.mockImplementationOnce(() =>
      Promise.reject(new DraftNotStoredError('not-openable')),
    )
    const gate = draftGateOf(fake.session)
    const heard = vi.fn()
    gate.subscribe(heard)
    gate.ensureStored()
    await Promise.resolve()
    await Promise.resolve()
    expect(gate.wait).toEqual({ kind: 'stopped', reason: 'draft-body-invalid' })
    expect(heard).toHaveBeenCalled()

    gate.ensureStored()
    expect(fake.ensureStored).toHaveBeenCalledTimes(2)
    expect(gate.wait).toEqual({ kind: 'saving' })
  })

  test.for([
    ['an abort', new DOMException('stopped', 'AbortError')],
    ['another error', new Error('the network fell over')],
  ] as const)('%s from ensureStored is not a stop', async ([, error]) => {
    const fake = fakeSession()
    fake.ensureStored.mockImplementationOnce(() => Promise.reject(error))
    const gate = draftGateOf(fake.session)
    const heard = vi.fn()
    gate.subscribe(heard)
    gate.ensureStored()
    await Promise.resolve()
    await Promise.resolve()
    expect(gate.wait).toEqual({ kind: 'saving' })
    expect(heard).not.toHaveBeenCalled()
  })

  test('a save stopped wins over a rejection, and the rejection over the phase', async () => {
    const fake = fakeSession()
    fake.ensureStored.mockImplementationOnce(() =>
      Promise.reject(new DraftNotStoredError('not-openable')),
    )
    fake.set({ draftId: null, revision: 0, save: { phase: 'offline' } })
    const gate = draftGateOf(fake.session)
    gate.ensureStored()
    await Promise.resolve()
    await Promise.resolve()
    expect(gate.wait).toEqual({ kind: 'stopped', reason: 'draft-body-invalid' })
    fake.set({
      draftId: null,
      revision: 0,
      save: { phase: 'stopped', reason: 'draft-limit-reached' },
    })
    expect(gate.wait).toEqual({ kind: 'stopped', reason: 'draft-limit-reached' })
  })

  test('listens to the session only while someone listens to the gate', () => {
    const fake = fakeSession()
    const gate = draftGateOf(fake.session)
    const stopOne = gate.subscribe(() => undefined)
    const stopTwo = gate.subscribe(() => undefined)
    expect(fake.listeners.size).toBe(1)
    stopOne()
    expect(fake.listeners.size).toBe(1)
    stopTwo()
    expect(fake.listeners.size).toBe(0)
  })
})

describe('storedDraftGate', () => {
  test('has its id at once and never asks for a save', () => {
    const gate = storedDraftGate('DRAFT2')
    expect(gate.draftId).toBe('DRAFT2')
    expect(() => gate.ensureStored()).not.toThrow()
  })
})
