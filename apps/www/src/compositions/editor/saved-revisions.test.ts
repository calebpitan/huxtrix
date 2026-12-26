import { describe, expect, test, vi } from 'vitest'

import {
  type RecordStorage,
  SAVED_REVISIONS_KEY,
  SAVED_REVISIONS_LIMIT,
  STALE_COPY_ANSWER_WAIT_MS,
  STALE_COPY_READ_DELAYS_MS,
  createSavedRevisions,
  decideCopy,
  getSavedRevisions,
} from './saved-revisions'

class MemoryStorage implements RecordStorage {
  values = new Map<string, string>()
  getItem(key: string) {
    return this.values.get(key) ?? null
  }
  setItem(key: string, value: string) {
    this.values.set(key, value)
  }
}

describe('the record', () => {
  test('marks a save unsettled, then settles it at the answered revision', () => {
    const record = createSavedRevisions(null)

    record.markUnsettled('a')
    expect(record.get('a')).toEqual({ revision: 0, unsettled: true })

    record.settle('a', 3)
    expect(record.get('a')).toEqual({ revision: 3, unsettled: false })
  })

  test('an unsettled save keeps its base revision, so a copy no newer than it is read again', () => {
    const record = createSavedRevisions(null)
    record.markUnsettled('a', 3)
    expect(record.get('a')).toEqual({ revision: 3, unsettled: true })
    expect(decideCopy(record.get('a'), 3, 0)).toMatchObject({ kind: 'read-again' })

    record.reset('b', 5)
    record.markUnsettled('b', 2)
    expect(record.get('b')).toEqual({ revision: 5, unsettled: true })
  })

  test('keeps the highest revision it has seen; a refusal settles without one', () => {
    const record = createSavedRevisions(null)
    record.settle('a', 5)
    record.settle('a', 4)
    expect(record.get('a')?.revision).toBe(5)

    record.markUnsettled('a')
    record.settle('a')
    expect(record.get('a')).toEqual({ revision: 5, unsettled: false })
  })

  test('reset makes the loaded revision what the tab knows, even a lower one', () => {
    const record = createSavedRevisions(null)
    record.markUnsettled('a')
    record.settle('a', 5)
    record.reset('a', 2)
    expect(record.get('a')).toEqual({ revision: 2, unsettled: false })
  })

  test('tells its listeners of each write', () => {
    const record = createSavedRevisions(null)
    const listener = vi.fn()
    const unsubscribe = record.subscribe(listener)

    record.markUnsettled('a')
    record.settle('a', 1)
    unsubscribe()
    record.settle('a', 2)

    expect(listener).toHaveBeenCalledTimes(2)
  })
})

describe('sessionStorage', () => {
  test('a new record in the same tab reads what the last one wrote', () => {
    const storage = new MemoryStorage()
    const first = createSavedRevisions(storage)
    first.markUnsettled('a')
    first.settle('b', 7)

    const afterReload = createSavedRevisions(storage)
    expect(afterReload.get('a')).toEqual({ revision: 0, unsettled: true })
    expect(afterReload.get('b')).toEqual({ revision: 7, unsettled: false })
  })

  test('holds ids, revisions and flags only, under one key', () => {
    const storage = new MemoryStorage()
    createSavedRevisions(storage).settle('draft-1', 2)

    expect([...storage.values.keys()]).toEqual([SAVED_REVISIONS_KEY])
    expect(JSON.parse(storage.values.get(SAVED_REVISIONS_KEY) ?? '')).toEqual([['draft-1', 2, 0]])
  })

  test('keeps the most recently written ids, up to the limit', () => {
    const storage = new MemoryStorage()
    const record = createSavedRevisions(storage)
    for (let index = 0; index <= SAVED_REVISIONS_LIMIT; index++) record.settle(`d${index}`, 1)
    // Writing the oldest again makes it the newest.
    record.settle('d1', 2)
    record.settle('d-new', 1)

    const stored = JSON.parse(storage.values.get(SAVED_REVISIONS_KEY) ?? '') as unknown[]
    expect(stored).toHaveLength(SAVED_REVISIONS_LIMIT)
    expect(record.get('d0')).toBeUndefined()
    expect(record.get('d2')).toBeUndefined()
    expect(record.get('d1')?.revision).toBe(2)
    expect(createSavedRevisions(storage).get('d-new')?.revision).toBe(1)
  })

  test('storage that throws on every call leaves the record working in memory', () => {
    const storage: RecordStorage = {
      getItem: () => {
        throw new Error('SecurityError')
      },
      setItem: () => {
        throw new Error('QuotaExceededError')
      },
    }
    const record = createSavedRevisions(storage)
    record.settle('a', 4)
    expect(record.get('a')?.revision).toBe(4)
  })

  test.each([
    ['not JSON', '{'],
    ['not an array', '{"a":1}'],
    ['entries of the wrong shape', '[["a",-1,0],["b","2",0],["",1,0],["c",1,2],["d",1.5,0],5]'],
    ['an id too long to be a draft id', JSON.stringify([['x'.repeat(65), 1, 0]])],
  ])('a stored value that is %s is ignored', (_name, text) => {
    const storage = new MemoryStorage()
    storage.setItem(SAVED_REVISIONS_KEY, text)
    const record = createSavedRevisions(storage)

    for (const id of ['a', 'b', '', 'c', 'd', 'x'.repeat(65)])
      expect(record.get(id)).toBeUndefined()
  })

  test('a good entry among bad ones is kept', () => {
    const storage = new MemoryStorage()
    storage.setItem(SAVED_REVISIONS_KEY, '[["a",-1,0],["b",3,1]]')
    expect(createSavedRevisions(storage).get('b')).toEqual({ revision: 3, unsettled: true })
  })
})

describe('decideCopy', () => {
  test('no record: load', () => {
    expect(decideCopy(undefined, 0, 0)).toEqual({ kind: 'load' })
  })

  test('settled: a copy at or past the revision loads; an older one is read again', () => {
    const record = { revision: 4, unsettled: false }
    expect(decideCopy(record, 4, 0)).toEqual({ kind: 'load' })
    expect(decideCopy(record, 5, 0)).toEqual({ kind: 'load' })
    expect(decideCopy(record, 3, 0)).toEqual({
      kind: 'read-again',
      delayMs: STALE_COPY_READ_DELAYS_MS[0],
    })
  })

  test('unsettled: only a newer copy can hold the save, and it resets the record', () => {
    const record = { revision: 4, unsettled: true }
    expect(decideCopy(record, 4, 0).kind).toBe('read-again')
    expect(decideCopy(record, 5, 0)).toEqual({ kind: 'load-and-reset' })
  })

  test('a new draft whose first save is unanswered waits for a row', () => {
    expect(decideCopy({ revision: 0, unsettled: true }, 0, 0).kind).toBe('read-again')
    expect(decideCopy({ revision: 0, unsettled: true }, 1, 0).kind).toBe('load-and-reset')
  })

  test('reads again at most three times, waits for the last answer, then loads anyway: 3 s at most', () => {
    const record = { revision: 4, unsettled: true }
    const delays: number[] = []
    let reads = 0
    for (;;) {
      const decision = decideCopy(record, 4, reads)
      if (decision.kind !== 'read-again') {
        expect(decision).toEqual({ kind: 'await-answer', delayMs: STALE_COPY_ANSWER_WAIT_MS })
        delays.push(STALE_COPY_ANSWER_WAIT_MS)
        break
      }
      delays.push(decision.delayMs)
      reads++
    }
    // The last read answered, or its wait over: what the server has is loaded.
    expect(decideCopy(record, 4, reads, true)).toEqual({ kind: 'load-and-reset' })
    // Its answer holding the save: loaded at once.
    expect(decideCopy(record, 5, reads)).toEqual({ kind: 'load-and-reset' })

    expect(reads).toBe(3)
    expect(delays.reduce((sum, delay) => sum + delay, 0)).toBe(3_000)
  })
})

describe('getSavedRevisions on the server', () => {
  test('there is no window here: each call is a new record, and none is shared', () => {
    expect(typeof window).toBe('undefined')
    const first = getSavedRevisions()
    const second = getSavedRevisions()
    expect(second).not.toBe(first)

    first.settle('a', 3)
    expect(second.get('a')).toBeUndefined()
    expect(getSavedRevisions().get('a')).toBeUndefined()
  })
})
