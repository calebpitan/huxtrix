import { MEDIA_LIMIT } from '@hux/content'

import { IDBFactory, IDBKeyRange, IDBObjectStore, IDBTransaction } from 'fake-indexeddb'
import { afterEach, describe, expect, test, vi } from 'vitest'

import {
  copyWrite,
  fieldsWith,
  memoryCopyBackend,
  paragraphJson,
  putRawCopy,
  rawCopies,
} from '../../../test/draft-copies'
import {
  COPY_LIMIT,
  COPY_MAX_AGE_MS,
  COPY_VERSION,
  createDraftCopies,
  parseCopy,
} from './draft-copies'
import type { SaveRequest } from './draft-save-queue'

const A = 'user-a'
const B = 'user-b'
const DRAFT = '01JFCPY0000000000000000001'
const OTHER = '01JFCPY0000000000000000002'
const SAVE = '01JFSAVE000000000000000001'

afterEach(() => {
  vi.restoreAllMocks()
})

function pending(): SaveRequest {
  return {
    id: DRAFT,
    baseRevision: 3,
    saveId: SAVE,
    changes: { title: 'Sent', body: [{ type: 'p', children: [{ text: 'Sent text' }] }] },
  }
}

/** `count` asset ids as the server mints them, each its own */
function assetIds(count: number): string[] {
  return Array.from({ length: count }, (_, n) => `01JFA55ET${String(n).padStart(17, '0')}`)
}

/** A stored value as this version writes it, for editing into a broken one. */
function storedValue(partial: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    v: COPY_VERSION,
    userId: A,
    draftId: DRAFT,
    baseRevision: 3,
    writtenAt: 1_000,
    writer: 'w',
    fields: fieldsWith({ title: 'Raw' }),
    bodyJson: paragraphJson('Raw text'),
    pendingJson: null,
    ...partial,
  }
}

describe('a copy', () => {
  test('is read back as written: the fields, the body and the request in flight', async () => {
    const copies = createDraftCopies({ backend: memoryCopyBackend(), userId: A, now: () => 5 })
    const written = await copies.write(copyWrite(DRAFT, { baseRevision: 3, pending: pending() }))
    expect(written).toEqual({ kind: 'written', writtenAt: 5 })

    const read = await copies.read(DRAFT)
    if (read.kind !== 'copy') throw new Error(read.kind)
    expect(read.copy).toMatchObject({
      draftId: DRAFT,
      baseRevision: 3,
      writtenAt: 5,
      fields: { title: 'Copy' },
      body: [{ type: 'p', children: [{ text: 'Copied text' }] }],
      pending: pending(),
    })
    expect(await copies.read(OTHER)).toEqual({ kind: 'none' })
  })

  test('of one account is never read by another', async () => {
    const backend = memoryCopyBackend()
    await createDraftCopies({ backend, userId: A }).write(copyWrite(DRAFT))

    expect(await createDraftCopies({ backend, userId: B }).read(DRAFT)).toEqual({ kind: 'none' })
    // Nor removed by its read.
    expect((await createDraftCopies({ backend, userId: A }).read(DRAFT)).kind).toBe('copy')
  })

  test('on an older revision never replaces one on a newer; at the same revision the later wins', async () => {
    let clock = 1
    const copies = createDraftCopies({ backend: memoryCopyBackend(), userId: A, now: () => clock })
    await copies.write(copyWrite(DRAFT, { baseRevision: 4, bodyJson: paragraphJson('Newer') }))
    clock = 2
    expect(
      await copies.write(copyWrite(DRAFT, { baseRevision: 3, bodyJson: paragraphJson('Older') })),
    ).toEqual({ kind: 'kept' })
    let read = await copies.read(DRAFT)
    expect(read.kind === 'copy' && read.copy.bodyJson).toBe(paragraphJson('Newer'))

    clock = 3
    await copies.write(copyWrite(DRAFT, { baseRevision: 4, bodyJson: paragraphJson('Latest') }))
    read = await copies.read(DRAFT)
    expect(read.kind === 'copy' && read.copy.bodyJson).toBe(paragraphJson('Latest'))
  })

  test('is removed only when it holds what the server holds', async () => {
    const copies = createDraftCopies({ backend: memoryCopyBackend(), userId: A })
    await copies.write(copyWrite(DRAFT, { bodyJson: paragraphJson('Typed after') }))

    await copies.removeIfHolds(DRAFT, {
      fields: fieldsWith({ title: 'Copy' }),
      bodyJson: paragraphJson('Copied text'),
    })
    expect((await copies.read(DRAFT)).kind).toBe('copy')

    await copies.removeIfHolds(DRAFT, {
      fields: fieldsWith({ title: 'Copy' }),
      bodyJson: paragraphJson('Typed after'),
    })
    expect(await copies.read(DRAFT)).toEqual({ kind: 'none' })
  })
})

describe('a write on hide (blind)', () => {
  test('puts at once with no read before it, and commits the transaction itself', async () => {
    const copies = createDraftCopies({ backend: memoryCopyBackend(), userId: A })
    // The database is open already: the page read the slot at load.
    await copies.read(DRAFT)
    const get = vi.spyOn(IDBObjectStore.prototype, 'get')
    const put = vi.spyOn(IDBObjectStore.prototype, 'put')
    const commit = vi.spyOn(IDBTransaction.prototype, 'commit')

    const written = copies.write(copyWrite(DRAFT, { pending: pending() }), { blind: true })
    // Issued before the task that called it ends: only microtasks have run.
    await Promise.resolve()
    await Promise.resolve()
    expect(put).toHaveBeenCalledOnce()
    expect(get).not.toHaveBeenCalled()
    expect(commit).toHaveBeenCalledOnce()
    expect((await written).kind).toBe('written')
    vi.restoreAllMocks()
    const read = await copies.read(DRAFT)
    expect(read.kind === 'copy' && read.copy.pending).toEqual(pending())
  })
})

describe('a copy that fails its check is removed, and the page goes on without it', () => {
  const broken: [string, Record<string, unknown>][] = [
    ['an older version', storedValue({ v: 0 })],
    ['no version', storedValue({ v: undefined })],
    ['a draft id that is not a ULID', storedValue({ draftId: 'not-an-id' })],
    ['a negative revision', storedValue({ baseRevision: -1 })],
    ['a title over the bound', storedValue({ fields: { title: 'x'.repeat(10_000) } })],
    ['a field of the wrong type', storedValue({ fields: { rewardsEnabled: 'yes' } })],
    // The image fields hold asset ids only, at most `MEDIA_LIMIT` of them (planted c1 to c3).
    [
      'a cover that is not an asset id',
      storedValue({ fields: fieldsWith({ title: 'Raw', coverAssetId: 'asset-1' }) }),
    ],
    [
      'a gallery holding one id that is not an asset id',
      storedValue({ fields: fieldsWith({ title: 'Raw', media: [...assetIds(2), 'upload-3'] }) }),
    ],
    [
      'a gallery longer than the server takes',
      storedValue({ fields: fieldsWith({ title: 'Raw', media: assetIds(MEDIA_LIMIT + 1) }) }),
    ],
    ['a body that is not JSON', storedValue({ bodyJson: '[{"type":' })],
    ['a body Plate would not open', storedValue({ bodyJson: '[{"type":"p"}]' })],
    [
      'a body too deep',
      storedValue({
        bodyJson: `${'[{"type":"p","children":'.repeat(200)}[{"text":""}]${'}]'.repeat(200)}`,
      }),
    ],
    ['a request in flight with a bad field', storedValue({ pendingJson: '{"id":"x"}' })],
    [
      'a request in flight for another draft',
      storedValue({
        pendingJson: JSON.stringify({ ...pending(), id: OTHER }),
      }),
    ],
  ]

  /** Read a moment after `storedValue`'s `writtenAt`: each row is refused for its own fault, not its age. */
  const soonAfter = () => 2_000

  test('the value the rows are made from is read back (each row fails for its own fault)', async () => {
    const backend = memoryCopyBackend()
    await putRawCopy(backend, storedValue())
    const read = await createDraftCopies({ backend, userId: A, now: soonAfter }).read(DRAFT)
    expect(read.kind).toBe('copy')
  })

  test.each(broken)('%s', async (_name, value) => {
    const backend = memoryCopyBackend()
    await putRawCopy(backend, value)
    const copies = createDraftCopies({ backend, userId: A, now: soonAfter })
    expect(await copies.read(String(value.draftId))).toEqual({ kind: 'none' })
    expect(await rawCopies(backend)).toEqual([])
  })

  test('the image fields at their bounds are read back: a cover id and a full gallery', async () => {
    const backend = memoryCopyBackend()
    const [cover] = assetIds(1)
    const media = assetIds(MEDIA_LIMIT)
    await putRawCopy(
      backend,
      storedValue({
        writtenAt: Date.now(),
        fields: fieldsWith({ title: 'Raw', coverAssetId: cover, media }),
      }),
    )
    const read = await createDraftCopies({ backend, userId: A }).read(DRAFT)
    expect(read.kind === 'copy' && read.copy.fields).toMatchObject({ coverAssetId: cover, media })
  })

  test('a copy older than 30 days', async () => {
    const backend = memoryCopyBackend()
    await putRawCopy(backend, storedValue({ writtenAt: 1_000 }))
    const copies = createDraftCopies({ backend, userId: A, now: () => 1_001 + COPY_MAX_AGE_MS })
    expect(await copies.read(DRAFT)).toEqual({ kind: 'none' })
    expect(await rawCopies(backend)).toEqual([])
  })

  test('a newer version’s copy is not used, not removed and not replaced', async () => {
    const backend = memoryCopyBackend()
    const newer = storedValue({ v: COPY_VERSION + 1, shape: 'unknown' })
    await putRawCopy(backend, newer)
    const copies = createDraftCopies({ backend, userId: A })

    expect(await copies.read(DRAFT)).toEqual({ kind: 'unknown-version' })
    expect(await copies.write(copyWrite(DRAFT, { baseRevision: 9 }))).toEqual({ kind: 'kept' })
    await copies.removeIfHolds(DRAFT, {
      fields: fieldsWith({ title: 'Raw' }),
      bodyJson: paragraphJson('Raw text'),
    })
    expect(await rawCopies(backend)).toEqual([newer])
  })
})

describe('the store stays small', () => {
  test(`an account keeps its ${COPY_LIMIT} newest copies`, async () => {
    let clock = 0
    const backend = memoryCopyBackend()
    const copies = createDraftCopies({ backend, userId: A, now: () => clock })
    const other = createDraftCopies({ backend, userId: B, now: () => clock })
    await other.write(copyWrite(DRAFT))
    const ids = Array.from(
      { length: COPY_LIMIT + 1 },
      (_, index) => `01JFCAP${String(index).padStart(19, '0')}`,
    )
    for (const id of ids) {
      clock += 1
      await copies.write(copyWrite(id))
    }

    expect(await copies.read(ids[0] ?? '')).toEqual({ kind: 'none' })
    expect((await copies.read(ids[1] ?? '')).kind).toBe('copy')
    expect((await copies.read(ids[COPY_LIMIT] ?? '')).kind).toBe('copy')
    // Another account's copies are not counted or touched.
    expect((await other.read(DRAFT)).kind).toBe('copy')
    expect(await rawCopies(backend)).toHaveLength(COPY_LIMIT + 1)
  })

  test('prune removes every account’s copies older than 30 days, by their age only', async () => {
    let clock = 0
    const backend = memoryCopyBackend()
    const a = createDraftCopies({ backend, userId: A, now: () => clock })
    const b = createDraftCopies({ backend, userId: B, now: () => clock })
    await a.write(copyWrite(DRAFT))
    await b.write(copyWrite(DRAFT))
    clock = 10
    await a.write(copyWrite(OTHER))
    clock = COPY_MAX_AGE_MS + 5

    await a.prune()
    const left = await rawCopies(backend)
    expect(left).toHaveLength(1)
    expect(left[0]).toMatchObject({ userId: A, draftId: OTHER })
  })

  test('clear removes one account’s copies and no other’s', async () => {
    const backend = memoryCopyBackend()
    const a = createDraftCopies({ backend, userId: A })
    const b = createDraftCopies({ backend, userId: B })
    await a.write(copyWrite(DRAFT))
    await a.write(copyWrite(OTHER))
    await b.write(copyWrite(DRAFT))

    await a.clear()
    expect(await rawCopies(backend)).toEqual([expect.objectContaining({ userId: B })])
  })

  test('remove removes the copy whatever it holds', async () => {
    const copies = createDraftCopies({ backend: memoryCopyBackend(), userId: A })
    await copies.write(copyWrite(DRAFT))
    await copies.remove(DRAFT)
    expect(await copies.read(DRAFT)).toEqual({ kind: 'none' })
  })
})

describe('no store', () => {
  test('no backend: nothing is read and every write fails', async () => {
    const copies = createDraftCopies({ backend: null, userId: A })
    expect(await copies.read(DRAFT)).toEqual({ kind: 'none' })
    expect(await copies.write(copyWrite(DRAFT))).toEqual({ kind: 'failed' })
    await expect(copies.remove(DRAFT)).resolves.toBeUndefined()
  })

  test('a browser that refuses to open the database', async () => {
    class Refusing extends IDBFactory {
      override open(): IDBOpenDBRequest {
        throw new DOMException('The operation is insecure.', 'SecurityError')
      }
    }
    const copies = createDraftCopies({
      backend: { factory: new Refusing(), keyRange: IDBKeyRange },
      userId: A,
    })
    expect(await copies.read(DRAFT)).toEqual({ kind: 'none' })
    expect(await copies.write(copyWrite(DRAFT))).toEqual({ kind: 'failed' })
  })

  test('a full store (the quota): the write fails and nothing is stored', async () => {
    const backend = memoryCopyBackend()
    const copies = createDraftCopies({ backend, userId: A })
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError')
    })
    expect(await copies.write(copyWrite(DRAFT))).toEqual({ kind: 'failed' })
    vi.restoreAllMocks()
    expect(await copies.read(DRAFT)).toEqual({ kind: 'none' })
  })
})

describe('parseCopy checks the ids the record is filed under (planted c2, c3)', () => {
  // A read through IndexedDB asks by `[userId, draftId]`, so it never meets a record whose ids
  // differ; the check guards what the store is given otherwise (a key the record does not match).
  test('a record of another account, or of another draft, is invalid', () => {
    const now = Date.now()
    const value = storedValue({ writtenAt: now })
    expect(parseCopy(value, { userId: A, draftId: DRAFT }, now).kind).toBe('copy')
    expect(parseCopy(value, { userId: B, draftId: DRAFT }, now)).toEqual({ kind: 'invalid' })
    expect(parseCopy(value, { userId: A, draftId: OTHER }, now)).toEqual({ kind: 'invalid' })
  })
})
