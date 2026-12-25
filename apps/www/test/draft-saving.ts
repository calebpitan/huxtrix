import { vi } from 'vitest'

import type { SaveOutcome, SaveRequest } from '@/compositions/editor/draft-save-queue'
import type { DraftSaving } from '@/compositions/editor/draft-store'
import { createSavedRevisions } from '@/compositions/editor/saved-revisions'

export interface FakeCall {
  request: SaveRequest
  /** Answers the call and lets the queue take the answer in. */
  answer: (outcome: SaveOutcome) => Promise<void>
}

/** The server's time of every save the fake applies. */
export const SAVED_AT = new Date('2026-12-18T10:00:00.000Z')

/** Lets promise callbacks run, and the timers due now (with fake timers). */
export const settleTimers = () => vi.advanceTimersByTimeAsync(0)

/**
 * Saving for a `DraftStore` with a fake transport: every call is kept, unanswered, until a test
 * answers it. New draft ids are `NEW_ID_1`, `NEW_ID_2`, ... in ULID form.
 */
export function createFakeSaving(options: { keepaliveMaxBytes?: number; online?: boolean } = {}) {
  const calls: FakeCall[] = []
  let ids = 0
  let saveIds = 0
  const online = { value: options.online ?? true }
  const onlineListeners = new Set<() => void>()
  const record = createSavedRevisions(null)
  const onCreated = vi.fn<NonNullable<DraftSaving['onCreated']>>()

  const saving: DraftSaving = {
    transport: {
      send: (request) =>
        new Promise<SaveOutcome>((resolve) => {
          calls.push({
            request: structuredClone(request),
            answer: async (outcome) => {
              resolve(outcome)
              await settleTimers()
            },
          })
        }),
    },
    env: {
      isOnline: () => online.value,
      onOnline: (listener) => {
        onlineListeners.add(listener)
        return () => onlineListeners.delete(listener)
      },
      random: () => 0.5,
      newSaveId: () => `01JFSAVE${String(++saveIds).padStart(18, '0')}`,
    },
    limits: {
      bodyLimits: { maxBytes: 1_000_000, maxDepth: 128 },
      keepaliveMaxBytes: options.keepaliveMaxBytes ?? 65_536,
    },
    record,
    newDraftId: () => `01JFNEW${String(++ids).padStart(19, '0')}`,
    onCreated,
  }

  /** The answer the server gives a save of `request` that it applied. */
  const applied = (request: SaveRequest, revision = request.baseRevision + 1): SaveOutcome => ({
    kind: 'saved',
    id: request.id,
    revision,
    created: request.baseRevision === 0,
    savedAt: SAVED_AT,
  })

  /** The browser goes back online: `online` fires. */
  const goOnline = async () => {
    online.value = true
    for (const listener of [...onlineListeners]) listener()
    await settleTimers()
  }

  return { saving, calls, record, online, goOnline, onCreated, applied }
}

/** An editor body string with one paragraph of `text`, as the article editor writes it. */
export function bodyOf(text: string): string {
  return JSON.stringify([{ type: 'p', children: [{ text }] }])
}
