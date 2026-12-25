import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { copyWrite, memoryCopyBackend, putRawCopy, rawCopies } from '../../../test/draft-copies'
import { bodyOf, createFakeSaving } from '../../../test/draft-saving'
import {
  COPY_VERSION,
  type CopyBackend,
  type CopyRead,
  type DraftCopies,
  createDraftCopies,
} from './draft-copies'
import { COPY_WRITE_INTERVAL_MS } from './draft-copy-writer'
import { SAVE_DELAY_MS } from './draft-save-queue'
import { COPY_READ_BOUND_MS, type DraftCopy, DraftStore, initialDraft } from './draft-store'

/** As `SAVE_AFTER_LEAVE_MS` in `DraftAutosave`: how long a left draft keeps retrying. */
const SAVE_AFTER_LEAVE_MS = 60_000

const USER = 'user-a'
const STORED = '01JFWR1TE00000000000000001'

// IndexedDB (fake-indexeddb) runs on `setImmediate`, which stays real.
beforeEach(() => {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
  })
})

afterEach(() => {
  vi.useRealTimers()
})

/** Lets IndexedDB's transactions run to their end. */
async function drain() {
  for (let turn = 0; turn < 30; turn++) {
    await new Promise<void>((resolve) => {
      setImmediate(resolve)
    })
  }
}

async function advance(ms: number) {
  await vi.advanceTimersByTimeAsync(ms)
  await drain()
}

function copyOf(title: string, revision: number): DraftCopy {
  return {
    draft: { ...initialDraft, title, body: bodyOf('Stored text') },
    revision,
    stored: { coverAssetId: null, media: [] },
    bodyIssue: null,
  }
}

/** A store with copies on `backend`, saving through a fake. */
function storeOn(backend: CopyBackend, wrap: (copies: DraftCopies) => DraftCopies = (c) => c) {
  const copies = wrap(createDraftCopies({ backend, userId: USER, now: () => Date.now() }))
  const store = new DraftStore({ copies })
  const fake = createFakeSaving()
  const onFirstCopy = vi.fn()
  store.enableSaving({ ...fake.saving, onFirstCopy })
  return { store, copies, fake, onFirstCopy }
}

/** The stored draft at `revision`, its copy read first (as its scope does). */
async function openStored(store: DraftStore, revision = 3) {
  store.readCopy(STORED)
  await drain()
  return store.open(STORED, copyOf('Stored', revision))
}

/** The title of each stored copy. */
function titlesOf(values: Record<string, unknown>[]): unknown[] {
  return values.map((value) => (value.fields as { title?: unknown } | undefined)?.title)
}

async function storedValues(backend: CopyBackend) {
  return (await rawCopies(backend)) as Record<string, unknown>[]
}

describe('when a copy is written', () => {
  test('at most once a second while the author types, and about a second after the last change', async () => {
    const backend = memoryCopyBackend()
    const { store, copies } = storeOn(backend)
    const session = await openStored(store)
    const write = vi.spyOn(copies, 'write')

    for (let key = 0; key < 15; key++) {
      session.updateDraft({ title: `Typing ${key}` })
      await advance(200)
    }
    // 3 s of typing: three writes, not fifteen.
    expect(write).toHaveBeenCalledTimes(3)
    await advance(COPY_WRITE_INTERVAL_MS)
    expect(write).toHaveBeenCalledTimes(3)
    expect((await storedValues(backend))[0]).toMatchObject({ fields: { title: 'Typing 14' } })
  })

  test('at once when the queue sends, holding the request that leaves', async () => {
    const backend = memoryCopyBackend()
    const { store, copies, fake } = storeOn(backend)
    const session = await openStored(store)
    const write = vi.spyOn(copies, 'write')
    session.updateDraft({ title: 'Sent' })
    await advance(SAVE_DELAY_MS)

    const call = fake.calls[0]
    if (!call) throw new Error('nothing was sent')
    const atSend = write.mock.calls.at(-1)?.[0]
    expect(atSend?.pending).toEqual(call.request)
    expect((await storedValues(backend))[0]).toMatchObject({
      baseRevision: 3,
      pendingJson: JSON.stringify(call.request),
    })
  })

  test('at once when the page is hidden', async () => {
    const backend = memoryCopyBackend()
    const { store, copies } = storeOn(backend)
    const session = await openStored(store)
    const write = vi.spyOn(copies, 'write')
    session.updateDraft({ title: 'Hidden' })
    store.writeCopiesNow()
    expect(write).toHaveBeenCalledOnce()
    await drain()
    expect((await storedValues(backend))[0]).toMatchObject({ fields: { title: 'Hidden' } })
  })

  test('"on this device" once written, not after a change, not after a failed write', async () => {
    const backend = memoryCopyBackend()
    const { store, copies } = storeOn(backend)
    const session = await openStored(store)
    session.updateDraft({ title: 'One' })
    await advance(COPY_WRITE_INTERVAL_MS)
    expect(session.getSnapshot().onDevice).toBe(true)

    session.updateDraft({ title: 'Two' })
    expect(session.getSnapshot().onDevice).toBe(false)
    vi.spyOn(copies, 'write').mockResolvedValue({ kind: 'failed' })
    await advance(COPY_WRITE_INTERVAL_MS)
    expect(session.getSnapshot().onDevice).toBe(false)
  })
})

describe('when a copy is removed', () => {
  test('once the server holds the same text', async () => {
    const backend = memoryCopyBackend()
    const { store, fake } = storeOn(backend)
    const session = await openStored(store)
    session.updateDraft({ title: 'Saved' })
    await advance(SAVE_DELAY_MS)
    const call = fake.calls[0]
    if (!call) throw new Error('nothing was sent')
    expect(await storedValues(backend)).toHaveLength(1)

    await call.answer(fake.applied(call.request))
    await drain()
    expect(await storedValues(backend)).toEqual([])
    expect(session.getSnapshot().onDevice).toBe(false)
  })

  test('not while it holds text typed after the request was built', async () => {
    const backend = memoryCopyBackend()
    const { store, fake } = storeOn(backend)
    const session = await openStored(store)
    session.updateDraft({ title: 'First' })
    await advance(SAVE_DELAY_MS)
    const call = fake.calls[0]
    if (!call) throw new Error('nothing was sent')
    session.updateDraft({ title: 'First, then more' })
    await advance(COPY_WRITE_INTERVAL_MS)

    await call.answer(fake.applied(call.request))
    await drain()
    expect(titlesOf(await storedValues(backend))).toEqual(['First, then more'])
  })

  test('when the draft stops for good (no longer there), and no other is written', async () => {
    const backend = memoryCopyBackend()
    const { store, copies, fake } = storeOn(backend)
    const session = await openStored(store)
    session.updateDraft({ title: 'Last words' })
    await advance(SAVE_DELAY_MS)
    const call = fake.calls[0]
    if (!call) throw new Error('nothing was sent')
    await call.answer({ kind: 'refused', reason: 'draft-not-found' })
    await drain()
    expect(await storedValues(backend)).toEqual([])

    const write = vi.spyOn(copies, 'write')
    session.updateDraft({ title: 'Typed after' })
    store.writeCopiesNow()
    await advance(COPY_WRITE_INTERVAL_MS)
    expect(write).not.toHaveBeenCalled()
  })

  test('a draft never stored that holds nothing again (typed, then emptied) has none', async () => {
    const backend = memoryCopyBackend()
    const { store } = storeOn(backend)
    const session = store.open(null)
    session.updateDraft({ title: 'a' })
    await advance(COPY_WRITE_INTERVAL_MS)
    expect(await storedValues(backend)).toHaveLength(1)

    session.updateDraft({ title: '' })
    await advance(COPY_WRITE_INTERVAL_MS)
    expect(await storedValues(backend)).toEqual([])
  })
})

describe('a new draft', () => {
  test('is written under the id minted for it, with nothing to read first; its first copy is told', async () => {
    const backend = memoryCopyBackend()
    const { store, onFirstCopy } = storeOn(backend)
    const session = store.open(null)
    session.updateDraft({ title: 'Never saved' })
    const id = session.saveQueue?.id
    await advance(COPY_WRITE_INTERVAL_MS)

    expect(await storedValues(backend)).toEqual([
      expect.objectContaining({ draftId: id, baseRevision: 0 }),
    ])
    expect(onFirstCopy).toHaveBeenCalledExactlyOnceWith(session, id)
    session.updateDraft({ title: 'Never saved, still' })
    await advance(COPY_WRITE_INTERVAL_MS)
    expect(onFirstCopy).toHaveBeenCalledOnce()
  })
})

describe('a copy this page has not read is never replaced or removed', () => {
  /** Copies whose reads answer only when `release` is called. */
  function slowReads() {
    let release: () => void = () => undefined
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const wrap = (copies: DraftCopies): DraftCopies => ({
      ...copies,
      read: async (id): Promise<CopyRead> => {
        await gate
        return copies.read(id)
      },
    })
    return { wrap, release: () => release() }
  }

  test('a read that finished after the bound found a copy: edits leave it byte for byte, and the next load has it', async () => {
    const backend = memoryCopyBackend()
    await createDraftCopies({ backend, userId: USER }).write(
      copyWrite(STORED, {
        baseRevision: 3,
        fields: { ...copyWrite(STORED).fields, title: 'Left' },
      }),
    )
    const before = await storedValues(backend)
    const slow = slowReads()
    const { store, copies } = storeOn(backend, slow.wrap)
    store.readCopy(STORED)
    await advance(COPY_READ_BOUND_MS)
    expect(store.copyReadOf(STORED)).toEqual({ kind: 'late' })

    const session = store.open(STORED, copyOf('Stored', 3))
    const write = vi.spyOn(copies, 'write')
    session.updateDraft({ title: 'Typed before the read' })
    await advance(COPY_WRITE_INTERVAL_MS)
    slow.release()
    await drain()
    expect(store.copyGateOf(STORED)).toBe('blocked')
    session.updateDraft({ title: 'Typed after the read' })
    store.writeCopiesNow()
    await advance(SAVE_DELAY_MS)

    expect(write).not.toHaveBeenCalled()
    expect(await storedValues(backend)).toEqual(before)
    expect(session.getSnapshot().onDevice).toBe(false)
    // The next load (a new store) reads it.
    const next = createDraftCopies({ backend, userId: USER })
    const read = await next.read(STORED)
    expect(read.kind === 'copy' && read.copy.fields.title).toBe('Left')
  })

  test('a read still going: nothing is written until it finishes, then the copy is written', async () => {
    const backend = memoryCopyBackend()
    const slow = slowReads()
    const { store, copies } = storeOn(backend, slow.wrap)
    store.readCopy(STORED)
    const session = store.open(STORED, copyOf('Stored', 3))
    const write = vi.spyOn(copies, 'write')
    session.updateDraft({ title: 'Waiting' })
    await advance(COPY_WRITE_INTERVAL_MS / 2)
    expect(write).not.toHaveBeenCalled()

    slow.release()
    await drain()
    await advance(COPY_WRITE_INTERVAL_MS)
    expect(write).toHaveBeenCalled()
  })

  test('a newer version’s copy: not used, not removed, not replaced', async () => {
    const backend = memoryCopyBackend()
    const newer = {
      v: COPY_VERSION + 1,
      userId: USER,
      draftId: STORED,
      future: true,
    }
    await putRawCopy(backend, newer)
    const { store, copies } = storeOn(backend)
    const session = await openStored(store)
    expect(store.copyGateOf(STORED)).toBe('blocked')
    const write = vi.spyOn(copies, 'write')
    session.updateDraft({ title: 'Typed here' })
    await advance(SAVE_DELAY_MS)
    expect(write).not.toHaveBeenCalled()
    expect(await storedValues(backend)).toEqual([newer])
  })
})

describe('two tabs on one draft', () => {
  test('the tab on the older revision cannot replace the copy of the newer, and one tab’s save leaves the other’s text', async () => {
    const backend = memoryCopyBackend()
    const newer = storeOn(backend)
    const older = storeOn(backend)
    const onNewer = await openStored(newer.store, 4)
    const onOlder = await openStored(older.store, 3)

    onNewer.updateDraft({ title: 'Newer tab' })
    await advance(COPY_WRITE_INTERVAL_MS)
    onOlder.updateDraft({ title: 'Older tab' })
    await advance(COPY_WRITE_INTERVAL_MS)
    const stored = await storedValues(backend)
    expect(titlesOf(stored)).toEqual(['Newer tab'])
    expect(stored[0]).toMatchObject({ baseRevision: 4 })
    expect(onOlder.getSnapshot().onDevice).toBe(false)

    // The older tab's save confirms its own text: the newer tab's copy stays.
    await advance(SAVE_DELAY_MS)
    const call = older.fake.calls[0]
    if (!call) throw new Error('nothing was sent')
    await call.answer(older.fake.applied(call.request))
    await drain()
    expect(titlesOf(await storedValues(backend))).toEqual(['Newer tab'])
  })
})

describe('a dropped draft has no copy (#73 with #74 and #78)', () => {
  test('deleted: the drop removes the copy', async () => {
    const backend = memoryCopyBackend()
    const { store } = storeOn(backend)
    const session = await openStored(store)
    session.updateDraft({ title: 'About to be deleted' })
    store.writeCopiesNow()
    await drain()
    expect(await storedValues(backend)).toHaveLength(1)

    const paused = await store.pauseSaving(STORED)
    paused.drop()
    await store.whenCopyRemoved(STORED)
    expect(await storedValues(backend)).toEqual([])
  })

  test('published: the copy is gone once the drop is waited for, and a late write does not bring it back', async () => {
    const backend = memoryCopyBackend()
    const { store, copies } = storeOn(backend)
    const session = await openStored(store)
    session.updateDraft({ title: 'Published words' })
    const paused = await store.pauseSaving(STORED)
    // A write issued just before the drop (the hide handler, say) is ordered before the removal.
    store.writeCopiesNow()
    paused.drop()
    await store.whenCopyRemoved(STORED)
    expect(await storedValues(backend)).toEqual([])

    // Callbacks that come late: the session is no longer held, and its writer is gone.
    const write = vi.spyOn(copies, 'write')
    session.updateDraft({ title: 'Typed after the drop' })
    store.writeCopiesNow()
    await advance(COPY_WRITE_INTERVAL_MS)
    expect(write).not.toHaveBeenCalled()
    expect(await storedValues(backend)).toEqual([])
  })
})

describe('published elsewhere while this page held the draft', () => {
  test('words typed here are kept in the copy while the page holds the session, never as on this device; gone when the author leaves', async () => {
    const backend = memoryCopyBackend()
    const { store, fake } = storeOn(backend)
    const session = await openStored(store)
    session.updateDraft({ title: 'Sent' })
    await advance(SAVE_DELAY_MS)
    const call = fake.calls[0]
    if (!call) throw new Error('nothing was sent')
    // Typed before the stop is known: not written yet (the throttle).
    session.updateDraft({ title: 'Late words' })
    await call.answer({ kind: 'refused', reason: 'draft-published' })
    await drain()

    expect(titlesOf(await storedValues(backend))).toEqual(['Late words'])
    expect(session.getSnapshot().onDevice).toBe(false)
    await advance(10 * COPY_WRITE_INTERVAL_MS)
    expect(titlesOf(await storedValues(backend))).toEqual(['Late words'])

    // The author leaves the create routes: the session's queue is let go of, and the copy with it.
    store.disableSaving(SAVE_AFTER_LEAVE_MS)
    await advance(SAVE_AFTER_LEAVE_MS)
    expect(await storedValues(backend)).toEqual([])
  })

  test('deleted elsewhere (no longer there): the copy goes at the stop', async () => {
    const backend = memoryCopyBackend()
    const { store, fake } = storeOn(backend)
    const session = await openStored(store)
    session.updateDraft({ title: 'Sent' })
    await advance(SAVE_DELAY_MS)
    const call = fake.calls[0]
    if (!call) throw new Error('nothing was sent')
    await call.answer({ kind: 'refused', reason: 'draft-not-found' })
    await drain()
    expect(await storedValues(backend)).toEqual([])
  })
})
