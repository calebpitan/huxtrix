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
  let snapshot: ReturnType<DraftSessionLike['getSnapshot']> = { draftId: null, save: null }
  const ensureStored = vi.fn<DraftSessionLike['ensureStored']>(() => new Promise(() => undefined))
  const session: DraftSessionLike = {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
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

describe('draftGateOf', () => {
  test('follows the first save, and gives the id once it is answered', () => {
    const fake = fakeSession()
    const gate = draftGateOf(fake.session)
    const heard = vi.fn()
    gate.subscribe(heard)
    expect(gate.draftId).toBeNull()
    expect(gate.wait).toEqual({ kind: 'saving' })

    fake.set({ draftId: null, save: { phase: 'failed' } })
    expect(gate.wait).toEqual({ kind: 'retrying' })
    fake.set({ draftId: null, save: { phase: 'offline' } })
    expect(gate.wait).toEqual({ kind: 'offline' })
    fake.set({ draftId: null, save: { phase: 'stopped', reason: 'draft-limit-reached' } })
    expect(gate.wait).toEqual({ kind: 'stopped', reason: 'draft-limit-reached' })
    fake.set({ draftId: null, save: { phase: 'stopped', reason: 'request-too-large' } })
    expect(gate.wait).toEqual({ kind: 'stopped', reason: 'draft-too-large' })

    fake.set({ draftId: 'DRAFT1', save: { phase: 'saved' } })
    expect(gate.draftId).toBe('DRAFT1')
    expect(heard).toHaveBeenCalledTimes(5)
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

  test('an abort or another error from ensureStored is not a stop', async () => {
    const fake = fakeSession()
    fake.ensureStored.mockImplementationOnce(() =>
      Promise.reject(new DOMException('stopped', 'AbortError')),
    )
    const gate = draftGateOf(fake.session)
    gate.ensureStored()
    await Promise.resolve()
    await Promise.resolve()
    expect(gate.wait).toEqual({ kind: 'saving' })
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
