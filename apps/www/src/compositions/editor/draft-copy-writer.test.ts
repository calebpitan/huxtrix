import { IDBObjectStore, IDBTransaction } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { copyWrite, memoryCopyBackend, putRawCopy, rawCopies } from '../../../test/draft-copies'
import { bodyOf, createFakeSaving } from '../../../test/draft-saving'
import {
  COPY_LIMIT,
  COPY_VERSION,
  type CopyBackend,
  type CopyRead,
  type DraftCopies,
  createDraftCopies,
} from './draft-copies'
import { COPY_WRITE_INTERVAL_MS } from './draft-copy-writer'
import { showsOnDevice } from './draft-save-copy'
import { SAVE_DELAY_MS } from './draft-save-queue'
import {
  COPY_READ_BOUND_MS,
  type DraftCopy,
  type DraftHandover,
  type DraftSaving,
  type DraftSession,
  DraftStore,
  initialDraft,
} from './draft-store'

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
  store.readRecovery(STORED)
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

  test('"on this device" once written, still after a change (a write is due), not after a failed write', async () => {
    const backend = memoryCopyBackend()
    const { store, copies } = storeOn(backend)
    const session = await openStored(store)
    session.updateDraft({ title: 'One' })
    await advance(COPY_WRITE_INTERVAL_MS)
    expect(session.getSnapshot().onDevice).toBe(true)

    session.updateDraft({ title: 'Two' })
    expect(session.getSnapshot().onDevice).toBe(true)
    vi.spyOn(copies, 'write').mockResolvedValue({ kind: 'failed' })
    await advance(COPY_WRITE_INTERVAL_MS)
    expect(session.getSnapshot().onDevice).toBe(false)
  })

  test('the word stays steady while the author types with a failing save (R3)', async () => {
    const backend = memoryCopyBackend()
    const { store, fake } = storeOn(backend)
    const session = await openStored(store)
    session.updateDraft({ title: 'Typed' })
    await advance(SAVE_DELAY_MS)
    const call = fake.calls[0]
    if (!call) throw new Error('nothing was sent')
    await call.answer({ kind: 'retry' })
    await advance(COPY_WRITE_INTERVAL_MS)
    const word = () => {
      const { save, onDevice } = session.getSnapshot()
      return save !== null && showsOnDevice(save, onDevice)
    }
    expect(word()).toBe(true)

    const seen: boolean[] = []
    for (let key = 0; key < 20; key++) {
      session.updateDraft({ title: `Typed ${String(key)}` })
      seen.push(word())
      await advance(300)
      seen.push(word())
    }
    expect(seen.every(Boolean)).toBe(true)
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
    store.readRecovery(STORED)
    await advance(COPY_READ_BOUND_MS)
    expect(store.recoveryReadOf(STORED)).toEqual({ kind: 'late' })

    const session = store.open(STORED, copyOf('Stored', 3))
    const write = vi.spyOn(copies, 'write')
    session.updateDraft({ title: 'Typed before the read' })
    await advance(COPY_WRITE_INTERVAL_MS)
    slow.release()
    await drain()
    expect(store.recoveryGateOf(STORED)).toBe('blocked')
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

  test('a read still going: the draft takes no change meanwhile', async () => {
    const backend = memoryCopyBackend()
    const slow = slowReads()
    const { store } = storeOn(backend, slow.wrap)
    store.readRecovery(STORED)
    const session = store.open(STORED, copyOf('Stored', 3))
    expect(session.getSnapshot().awaitingRecovery).toBe(true)
    session.updateDraft({ title: 'Dropped' })
    expect(session.getSnapshot().draft.title).toBe('Stored')

    slow.release()
    await drain()
    expect(session.getSnapshot().awaitingRecovery).toBe(false)
    session.updateDraft({ title: 'Taken' })
    expect(session.getSnapshot().draft.title).toBe('Taken')
  })

  test('a read still going for a session with changes of its own: nothing is written until it finishes', async () => {
    const backend = memoryCopyBackend()
    const slow = slowReads()
    const { store, copies } = storeOn(backend, slow.wrap)
    const session = store.open(STORED, copyOf('Stored', 3))
    session.updateDraft({ title: 'Waiting' })
    store.readRecovery(STORED)
    const write = vi.spyOn(copies, 'write')
    session.updateDraft({ title: 'Still waiting' })
    await advance(COPY_WRITE_INTERVAL_MS)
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
    expect(store.recoveryGateOf(STORED)).toBe('blocked')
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

describe('the write on hide (R2)', () => {
  test('puts in the hide task with no read before it, commits, and holds the request the flush made; a reload resends it and ends saved', async () => {
    const backend = memoryCopyBackend()
    const { store, fake } = storeOn(backend)
    const session = await openStored(store)
    session.updateDraft({ title: 'Typed, then reload' })

    // A spy calls through: the reads still happen, and are counted.
    const get = vi.spyOn(IDBObjectStore.prototype, 'get')
    const put = vi.spyOn(IDBObjectStore.prototype, 'put')
    const commit = vi.spyOn(IDBTransaction.prototype, 'commit')

    // The hide handler, as `DraftAutosave` runs it: the copy, then the flush, in one task.
    store.writeCopiesNow()
    void store.flushAll()
    // Only microtasks of that task: no request has been answered.
    for (let turn = 0; turn < 5; turn++) await Promise.resolve()
    expect(get).not.toHaveBeenCalled()
    expect(put.mock.calls.length).toBeGreaterThanOrEqual(1)
    expect(commit).toHaveBeenCalled()
    vi.restoreAllMocks()

    const call = fake.calls[0]
    if (!call) throw new Error('the flush sent nothing')
    await drain()
    const stored = await storedValues(backend)
    expect(stored[0]).toMatchObject({ baseRevision: 3, pendingJson: JSON.stringify(call.request) })

    // The page goes. Reloaded, the keepalive save having landed (the server is at 4 with that
    // text): the copy holds what the server holds, so it goes, and nothing conflicts.
    const landedStore = storeOn(backend)
    landedStore.store.readRecovery(STORED)
    await drain()
    const landed = copyOf('Typed, then reload', 4)
    expect(landedStore.store.takeRecovery(STORED, { revision: 4, read: () => landed })).toBe(
      'removed',
    )
    await drain()
    expect(await storedValues(backend)).toEqual([])
  })

  test('the keepalive save did not land: the reload sends the same request again and ends saved', async () => {
    const backend = memoryCopyBackend()
    const { store, fake } = storeOn(backend)
    const session = await openStored(store)
    session.updateDraft({ title: 'Typed, then reload' })
    store.writeCopiesNow()
    void store.flushAll()
    await drain()
    const call = fake.calls[0]
    if (!call) throw new Error('the flush sent nothing')

    const next = storeOn(backend)
    next.store.readRecovery(STORED)
    await drain()
    const server = { revision: 3, read: () => copyOf('Stored', 3) }
    expect(next.store.takeRecovery(STORED, server)).toBe('restored')
    next.store.get(STORED)?.startRestore()
    await drain()
    const resent = next.fake.calls[0]
    if (!resent) throw new Error('nothing was resent')
    expect(resent.request.saveId).toBe(call.request.saveId)
    await resent.answer(next.fake.applied(resent.request))
    await drain()
    expect(next.store.get(STORED)?.getSnapshot().save).toMatchObject({ phase: 'saved' })
    expect(next.fake.calls).toHaveLength(1)
  })
})

describe('a session of this page load (S3)', () => {
  test('taken over from the handover: its own copy is superseded by it, and it goes on writing', async () => {
    const backend = memoryCopyBackend()
    const handover = new Map()
    const copies = createDraftCopies({ backend, userId: USER, now: () => Date.now() })
    const first = new DraftStore({ copies, handover })
    first.enableSaving(createFakeSaving().saving)
    first.readRecovery(STORED)
    await drain()
    const session = first.open(STORED, copyOf('Stored', 3))
    session.updateDraft({ title: 'Before leaving' })
    await advance(COPY_WRITE_INTERVAL_MS)
    expect(titlesOf(await storedValues(backend))).toEqual(['Before leaving'])
    first.disableSaving(SAVE_AFTER_LEAVE_MS)

    // Back into the create routes in the same tab: a new store takes the session over.
    const second = new DraftStore({ copies, handover })
    second.enableSaving(createFakeSaving().saving)
    second.readRecovery(STORED)
    await drain()
    const source = { revision: 3, read: () => copyOf('Stored', 3) }
    const taken = second.open(STORED, source)
    expect(taken).toBe(session)
    second.claim(taken)
    expect(second.takeRecovery(STORED, source)).toBe('none')
    expect(second.recoveryGateOf(STORED)).toBe('free')

    taken.updateDraft({ title: 'After coming back' })
    await advance(COPY_WRITE_INTERVAL_MS)
    expect(titlesOf(await storedValues(backend))).toEqual(['After coming back'])
  })

  test('taken over: the new store gate governs it, so a copy from another tab found meanwhile is left alone', async () => {
    const backend = memoryCopyBackend()
    const handover = new Map()
    const copies = createDraftCopies({ backend, userId: USER, now: () => Date.now() })
    const first = new DraftStore({ copies, handover })
    first.enableSaving(createFakeSaving().saving)
    first.readRecovery(STORED)
    await drain()
    const session = first.open(STORED, copyOf('Stored', 3))
    session.updateDraft({ title: 'Before leaving' })
    await advance(COPY_WRITE_INTERVAL_MS)
    first.disableSaving(SAVE_AFTER_LEAVE_MS)

    // Another tab wrote the slot since.
    await createDraftCopies({ backend, userId: USER }).write(
      copyWrite(STORED, {
        baseRevision: 3,
        writer: 'another-tab',
        fields: { ...copyWrite(STORED).fields, title: 'Another tab' },
      }),
    )
    const second = new DraftStore({ copies, handover })
    second.enableSaving(createFakeSaving().saving)
    second.readRecovery(STORED)
    await drain()
    const source = { revision: 3, read: () => copyOf('Stored', 3) }
    const taken = second.open(STORED, source)
    second.claim(taken)
    expect(second.takeRecovery(STORED, source)).toBe('none')
    expect(second.recoveryGateOf(STORED)).toBe('blocked')

    taken.updateDraft({ title: 'After coming back' })
    second.writeCopiesNow()
    await advance(COPY_WRITE_INTERVAL_MS)
    expect(titlesOf(await storedValues(backend))).toEqual(['Another tab'])
  })

  test('taken over in the app order (render, then saving on): typed text reaches the copy, and a hide writes it', async () => {
    const backend = memoryCopyBackend()
    const handover = new Map()
    const copies = createDraftCopies({ backend, userId: USER, now: () => Date.now() })
    const first = new DraftStore({ copies, handover })
    first.enableSaving(createFakeSaving().saving)
    first.readRecovery(STORED)
    await drain()
    const session = first.open(STORED, copyOf('Stored', 3))
    session.updateDraft({ title: 'Before leaving' })
    await advance(COPY_WRITE_INTERVAL_MS)
    expect(session.getSnapshot().onDevice).toBe(true)
    first.disableSaving(SAVE_AFTER_LEAVE_MS)

    // The scopes render first (the read, the takeover); the layout's effect turns saving on.
    const second = new DraftStore({ copies, handover })
    const source = { revision: 3, read: () => copyOf('Stored', 3) }
    second.readRecovery(STORED)
    const taken = second.open(STORED, source)
    expect(taken).toBe(session)
    second.claim(taken)
    second.enableSaving(createFakeSaving().saving)
    await drain()
    expect(second.takeRecovery(STORED, source)).toBe('none')
    expect(second.recoveryGateOf(STORED)).toBe('free')

    taken.updateDraft({ title: 'After coming back' })
    await advance(COPY_WRITE_INTERVAL_MS)
    expect(titlesOf(await storedValues(backend))).toEqual(['After coming back'])
    expect(taken.getSnapshot().onDevice).toBe(true)

    taken.updateDraft({ title: 'Then hidden' })
    second.writeCopiesNow()
    await drain()
    expect(titlesOf(await storedValues(backend))).toEqual(['Then hidden'])
  })

  test('taken over before saving is on: a change meanwhile still has a writer (the old one), and "on this device" is true', async () => {
    const backend = memoryCopyBackend()
    const handover = new Map()
    const copies = createDraftCopies({ backend, userId: USER, now: () => Date.now() })
    const first = new DraftStore({ copies, handover })
    first.enableSaving(createFakeSaving().saving)
    first.readRecovery(STORED)
    await drain()
    const session = first.open(STORED, copyOf('Stored', 3))
    session.updateDraft({ title: 'Before leaving' })
    await advance(COPY_WRITE_INTERVAL_MS)
    first.disableSaving(SAVE_AFTER_LEAVE_MS)

    const second = new DraftStore({ copies, handover })
    const taken = second.open(STORED, { revision: 3, read: () => copyOf('Stored', 3) })
    taken.updateDraft({ title: 'Before saving is on' })
    await advance(COPY_WRITE_INTERVAL_MS)
    expect(titlesOf(await storedValues(backend))).toEqual(['Before saving is on'])
    expect(taken.getSnapshot().onDevice).toBe(true)
  })

  test('taken over in the app order, another tab having written meanwhile: the new store gate governs it', async () => {
    const backend = memoryCopyBackend()
    const handover = new Map()
    const copies = createDraftCopies({ backend, userId: USER, now: () => Date.now() })
    const first = new DraftStore({ copies, handover })
    first.enableSaving(createFakeSaving().saving)
    first.readRecovery(STORED)
    await drain()
    const session = first.open(STORED, copyOf('Stored', 3))
    session.updateDraft({ title: 'Before leaving' })
    await advance(COPY_WRITE_INTERVAL_MS)
    first.disableSaving(SAVE_AFTER_LEAVE_MS)
    await drain()
    await createDraftCopies({ backend, userId: USER }).write(
      copyWrite(STORED, {
        baseRevision: 3,
        writer: 'another-tab',
        fields: { ...copyWrite(STORED).fields, title: 'Another tab' },
      }),
    )

    const second = new DraftStore({ copies, handover })
    const source = { revision: 3, read: () => copyOf('Stored', 3) }
    second.readRecovery(STORED)
    const taken = second.open(STORED, source)
    second.claim(taken)
    second.enableSaving(createFakeSaving().saving)
    await drain()
    expect(second.takeRecovery(STORED, source)).toBe('none')
    expect(second.recoveryGateOf(STORED)).toBe('blocked')

    taken.updateDraft({ title: 'After coming back' })
    await advance(COPY_WRITE_INTERVAL_MS)
    second.writeCopiesNow()
    await drain()
    expect(titlesOf(await storedValues(backend))).toEqual(['Another tab'])
  })
})

describe('what a blind write gives up (T2, T4)', () => {
  test('a page told "kept" (the slot is on a newer base) and then hidden reads first: the newer copy stays', async () => {
    const backend = memoryCopyBackend()
    const newer = storeOn(backend)
    const older = storeOn(backend)
    const onNewer = await openStored(newer.store, 4)
    const onOlder = await openStored(older.store, 3)
    onNewer.updateDraft({ title: 'Newer tab' })
    await advance(COPY_WRITE_INTERVAL_MS)
    onOlder.updateDraft({ title: 'Older tab' })
    await advance(COPY_WRITE_INTERVAL_MS)
    expect(onOlder.getSnapshot().onDevice).toBe(false)

    older.store.writeCopiesNow()
    await drain()
    const stored = await storedValues(backend)
    expect(stored.map((value) => [titlesOf([value])[0], value.baseRevision])).toEqual([
      ['Newer tab', 4],
    ])
    expect(onOlder.getSnapshot().onDevice).toBe(false)
  })

  test('a newer version written after this page read the slot: kept by the ordinary write, and by the hide', async () => {
    const backend = memoryCopyBackend()
    const { store } = storeOn(backend)
    const session = await openStored(store)
    session.updateDraft({ title: 'Typed here' })
    await advance(COPY_WRITE_INTERVAL_MS)
    await putRawCopy(backend, { v: COPY_VERSION + 1, userId: USER, draftId: STORED, future: true })
    session.updateDraft({ title: 'Typed here, more' })
    await advance(COPY_WRITE_INTERVAL_MS)
    expect((await storedValues(backend)).map((value) => value.v)).toEqual([COPY_VERSION + 1])

    store.writeCopiesNow()
    await drain()
    expect((await storedValues(backend)).map((value) => value.v)).toEqual([COPY_VERSION + 1])
    expect(session.getSnapshot().onDevice).toBe(false)
  })

  test('a first copy written blind over the limit is trimmed by the next ordinary write', async () => {
    const backend = memoryCopyBackend()
    const seed = createDraftCopies({ backend, userId: USER, now: () => Date.now() })
    for (let n = 0; n < COPY_LIMIT; n++) {
      await seed.write(copyWrite(`01JFWR1TE000000000000001${String(n).padStart(2, '0')}`))
      await advance(5)
    }
    const { store } = storeOn(backend)
    const session = await openStored(store)
    session.updateDraft({ title: 'Twenty-sixth' })
    store.writeCopiesNow()
    await drain()
    expect(await storedValues(backend)).toHaveLength(COPY_LIMIT + 1)

    session.updateDraft({ title: 'Twenty-sixth, more' })
    await advance(COPY_WRITE_INTERVAL_MS)
    const stored = await storedValues(backend)
    expect(stored).toHaveLength(COPY_LIMIT)
    expect(titlesOf(stored)).toContain('Twenty-sixth, more')
  })
})

describe('discarding the copy (L3, for #72 "use the saved version")', () => {
  test('removes the copy whatever it holds, turns "on this device" off, and the next change writes again', async () => {
    const backend = memoryCopyBackend()
    const { store } = storeOn(backend)
    const session = await openStored(store)
    session.updateDraft({ title: 'Words the author discards' })
    await advance(COPY_WRITE_INTERVAL_MS)
    expect(titlesOf(await storedValues(backend))).toEqual(['Words the author discards'])
    expect(session.getSnapshot().onDevice).toBe(true)

    session.discardRecoveryCopy()
    expect(session.getSnapshot().onDevice).toBe(false)
    await drain()
    expect(await storedValues(backend)).toEqual([])

    session.updateDraft({ title: 'Typed after' })
    await advance(COPY_WRITE_INTERVAL_MS)
    expect(titlesOf(await storedValues(backend))).toEqual(['Typed after'])
  })

  test('a load of the draft after it finds no copy', async () => {
    const backend = memoryCopyBackend()
    const { store } = storeOn(backend)
    const session = await openStored(store)
    session.updateDraft({ title: 'Words the author discards' })
    await advance(COPY_WRITE_INTERVAL_MS)
    session.discardRecoveryCopy()
    await drain()

    const next = storeOn(backend).store
    next.readRecovery(STORED)
    await drain()
    expect(next.recoveryReadOf(STORED)).toEqual({ kind: 'read', read: { kind: 'none' } })
    const source = { revision: 3, read: () => copyOf('Stored', 3) }
    const opened = next.open(STORED, source)
    expect(next.takeRecovery(STORED, source)).toBe('none')
    expect(opened.getSnapshot().draft.title).toBe('Stored')
  })
})

/** Holds every copy write until `release`. */
function slowWrites() {
  let release: () => void = () => undefined
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  const wrap = (copies: DraftCopies): DraftCopies => ({
    ...copies,
    write: (copy, options) => held.then(() => copies.write(copy, options)),
  })
  return { wrap, release: () => release() }
}

/**
 * A session left by one store with something unsaved and taken over by the next, in the app's
 * order: the scopes render (the read, the takeover, the decision), their effects claim it, then
 * the layout's effect turns saving on.
 */
async function leaveAndTakeOver(options: {
  backend: CopyBackend
  copies: DraftCopies
  handover: DraftHandover
  session: DraftSession
  first: DraftStore
  key: string
  saving?: DraftSaving
}) {
  options.first.disableSaving(SAVE_AFTER_LEAVE_MS)
  await drain()
  const second = new DraftStore({ copies: options.copies, handover: options.handover })
  second.readRecovery(options.key)
  await drain()
  const taken = second.open(options.key)
  expect(taken).toBe(options.session)
  second.takeRecovery(options.key, undefined)
  second.claim(taken)
  second.enableSaving(options.saving ?? createFakeSaving().saving)
  await drain()
  return { second, taken }
}

function sharedCopies() {
  const backend = memoryCopyBackend()
  const handover: DraftHandover = new Map()
  const copies = createDraftCopies({ backend, userId: USER, now: () => Date.now() })
  return { backend, handover, copies }
}

describe('the writer (planted w8, w19)', () => {
  test('a hide with nothing unsaved writes nothing', async () => {
    const backend = memoryCopyBackend()
    const { store, copies, fake } = storeOn(backend)
    const session = await openStored(store)
    session.updateDraft({ title: 'Typed' })
    await advance(SAVE_DELAY_MS)
    const call = fake.calls[0]
    if (!call) throw new Error('expected a save')
    await call.answer(fake.applied(call.request))
    await drain()
    expect(session.getSnapshot().save?.unsaved).toBe(false)
    expect(await storedValues(backend)).toEqual([])

    const write = vi.spyOn(copies, 'write')
    store.writeCopiesNow()
    await drain()
    expect(write).not.toHaveBeenCalled()
    expect(await storedValues(backend)).toEqual([])
  })

  test('a write answered after the save landed does not turn "on this device" on', async () => {
    const backend = memoryCopyBackend()
    const slow = slowWrites()
    const { store, fake } = storeOn(backend, slow.wrap)
    const session = await openStored(store)
    session.updateDraft({ title: 'Typed' })
    await advance(SAVE_DELAY_MS)
    const call = fake.calls[0]
    if (!call) throw new Error('expected a save')
    await call.answer(fake.applied(call.request))
    expect(session.getSnapshot().save?.unsaved).toBe(false)

    slow.release()
    await drain()
    expect(session.getSnapshot().onDevice).toBe(false)
  })
})

describe('the handover passes the writer state on (planted w14, w23 to w26)', () => {
  test('after a kept answer the next writer reads before it writes on hide: the newer copy stays', async () => {
    const { backend, handover, copies } = sharedCopies()
    const first = new DraftStore({ copies, handover })
    first.enableSaving(createFakeSaving().saving)
    first.readRecovery(STORED)
    await drain()
    const session = first.open(STORED, copyOf('Stored', 3))
    session.updateDraft({ title: 'Before leaving' })
    await advance(COPY_WRITE_INTERVAL_MS)
    first.disableSaving(SAVE_AFTER_LEAVE_MS)
    await drain()

    // The scopes render: the read finds this page load's copy, and the session supersedes it.
    const second = new DraftStore({ copies, handover })
    second.readRecovery(STORED)
    await drain()
    const taken = second.open(STORED)
    expect(second.takeRecovery(STORED, undefined)).toBe('none')
    expect(second.recoveryGateOf(STORED)).toBe('free')
    // Another tab moves the slot on; the old writer, still on, is answered kept.
    await createDraftCopies({ backend, userId: USER }).write(
      copyWrite(STORED, {
        baseRevision: 4,
        writer: 'another-tab',
        fields: { ...copyWrite(STORED).fields, title: 'Another tab' },
      }),
    )
    taken.updateDraft({ title: 'Typed before saving is on' })
    await advance(COPY_WRITE_INTERVAL_MS)
    expect(taken.getSnapshot().onDevice).toBe(false)

    second.claim(taken)
    second.enableSaving(createFakeSaving().saving)
    taken.updateDraft({ title: 'Then hidden' })
    second.writeCopiesNow()
    await drain()
    expect(titlesOf(await storedValues(backend))).toEqual(['Another tab'])
  })

  test('after a final stop (not found) the next writer writes nothing', async () => {
    const { backend, handover, copies } = sharedCopies()
    const first = new DraftStore({ copies, handover })
    const fake = createFakeSaving()
    first.enableSaving(fake.saving)
    first.readRecovery(STORED)
    await drain()
    const session = first.open(STORED, copyOf('Stored', 3))
    session.updateDraft({ title: 'Typed' })
    await advance(SAVE_DELAY_MS)
    await fake.calls[0]?.answer({ kind: 'refused', reason: 'draft-not-found' })
    await drain()
    expect(await storedValues(backend)).toEqual([])

    const { taken } = await leaveAndTakeOver({
      backend,
      copies,
      handover,
      session,
      first,
      key: STORED,
    })
    taken.updateDraft({ title: 'After the stop' })
    await advance(COPY_WRITE_INTERVAL_MS)
    expect(await storedValues(backend)).toEqual([])
  })

  test('a copy kept at a published stop outlives the handover, and goes when the session is let go', async () => {
    const { backend, handover, copies } = sharedCopies()
    const first = new DraftStore({ copies, handover })
    const fake = createFakeSaving()
    first.enableSaving(fake.saving)
    first.readRecovery(STORED)
    await drain()
    const session = first.open(STORED, copyOf('Stored', 3))
    session.updateDraft({ title: 'Typed before it was published elsewhere' })
    await advance(SAVE_DELAY_MS)
    await fake.calls[0]?.answer({ kind: 'refused', reason: 'draft-published' })
    await drain()
    const kept = ['Typed before it was published elsewhere']
    expect(titlesOf(await storedValues(backend))).toEqual(kept)

    const { second } = await leaveAndTakeOver({
      backend,
      copies,
      handover,
      session,
      first,
      key: STORED,
    })
    expect(titlesOf(await storedValues(backend))).toEqual(kept)

    second.disableSaving(SAVE_AFTER_LEAVE_MS)
    await advance(SAVE_AFTER_LEAVE_MS)
    expect(await storedValues(backend)).toEqual([])
  })

  test('the first-copy call is made once across a handover', async () => {
    const { backend, handover, copies } = sharedCopies()
    const first = new DraftStore({ copies, handover })
    const onFirstCopy = vi.fn()
    first.enableSaving({ ...createFakeSaving().saving, onFirstCopy })
    const session = first.open(null)
    session.updateDraft({ title: 'A new draft' })
    await advance(COPY_WRITE_INTERVAL_MS)
    expect(onFirstCopy).toHaveBeenCalledOnce()
    const minted = session.saveQueue?.id
    if (!minted) throw new Error('expected a minted id')

    const onFirstCopyAgain = vi.fn()
    const { taken } = await leaveAndTakeOver({
      backend,
      copies,
      handover,
      session,
      first,
      key: minted,
      saving: { ...createFakeSaving().saving, onFirstCopy: onFirstCopyAgain },
    })
    taken.updateDraft({ title: 'A new draft, more' })
    await advance(COPY_WRITE_INTERVAL_MS)
    expect(titlesOf(await storedValues(backend))).toEqual(['A new draft, more'])
    expect(onFirstCopyAgain).not.toHaveBeenCalled()
    expect(onFirstCopy).toHaveBeenCalledOnce()
  })
})

describe('the store (planted s5, s8, s16, s20, s23)', () => {
  test('a session with changes of its own is not held for the read: a change made at once is kept', async () => {
    const { store } = storeOn(memoryCopyBackend())
    const session = store.open(STORED, copyOf('Stored', 3))
    session.updateDraft({ title: 'Mine' })
    store.readRecovery(STORED)
    expect(session.getSnapshot().awaitingRecovery).toBe(false)
    session.updateDraft({ title: 'Mine, more' })
    expect(session.getSnapshot().draft.title).toBe('Mine, more')
    await drain()
  })

  test('a draft minted on this page is not read', async () => {
    const { store, copies } = storeOn(memoryCopyBackend())
    const session = store.open(null)
    session.updateDraft({ title: 'A new draft' })
    const minted = session.saveQueue?.id
    if (!minted) throw new Error('expected a minted id')
    const read = vi.spyOn(copies, 'read')
    store.readRecovery(minted)
    await drain()
    expect(read).not.toHaveBeenCalled()
    expect(store.recoveryGateOf(minted)).toBe('free')
    session.updateDraft({ title: 'Typed at once' })
    expect(session.getSnapshot().draft.title).toBe('Typed at once')
  })

  test('a restore prepared for a session that has a queue does nothing', async () => {
    const backend = memoryCopyBackend()
    await createDraftCopies({ backend, userId: USER }).write(
      copyWrite(STORED, {
        baseRevision: 3,
        fields: { ...copyWrite(STORED).fields, title: 'From the copy' },
      }),
    )
    const read = await createDraftCopies({ backend, userId: USER }).read(STORED)
    if (read.kind !== 'copy') throw new Error('expected the copy')
    const { store } = storeOn(backend)
    const session = await openStored(store)
    session.updateDraft({ title: 'Mine' })
    session.prepareRestore(read.copy, { ...session.getSnapshot().draft, title: 'From the copy' })
    expect(session.getSnapshot().draft.title).toBe('Mine')
  })

  test('after a restore the gate is free: what is typed next is copied', async () => {
    const backend = memoryCopyBackend()
    await createDraftCopies({ backend, userId: USER }).write(
      copyWrite(STORED, {
        baseRevision: 3,
        writer: 'an-earlier-page',
        fields: { ...copyWrite(STORED).fields, title: 'From the copy' },
      }),
    )
    const { store } = storeOn(backend)
    store.readRecovery(STORED)
    await drain()
    const source = { revision: 3, read: () => copyOf('Stored', 3) }
    const session = store.open(STORED, source)
    expect(store.takeRecovery(STORED, source)).toBe('restored')
    session.startRestore()
    expect(store.recoveryGateOf(STORED)).toBe('free')

    session.updateDraft({ title: 'Typed after the restore' })
    await advance(COPY_WRITE_INTERVAL_MS)
    expect(titlesOf(await storedValues(backend))).toEqual(['Typed after the restore'])
  })

  test('when the queue goes, "on this device" goes with it', async () => {
    const backend = memoryCopyBackend()
    const { store } = storeOn(backend)
    const session = await openStored(store)
    session.updateDraft({ title: 'Typed' })
    await advance(COPY_WRITE_INTERVAL_MS)
    expect(session.getSnapshot().onDevice).toBe(true)
    session.disposeQueue()
    expect(session.getSnapshot().onDevice).toBe(false)
  })
})

describe('discarding the copy, the writer (planted on round 3)', () => {
  /** Holds every copy read until `release` */
  function heldReads() {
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

  async function earlierCopy(backend: CopyBackend, title: string) {
    await createDraftCopies({ backend, userId: USER }).write(
      copyWrite(STORED, {
        baseRevision: 3,
        writer: 'an-earlier-page',
        fields: { ...copyWrite(STORED).fields, title },
      }),
    )
  }

  test('a copy that no longer holds the session’s text (the author took the saved version) is removed too', async () => {
    const backend = memoryCopyBackend()
    const { store } = storeOn(backend)
    const session = await openStored(store)
    session.updateDraft({ title: 'Words the author discards' })
    await advance(COPY_WRITE_INTERVAL_MS)
    expect(titlesOf(await storedValues(backend))).toEqual(['Words the author discards'])

    // As #72 does: the session takes other text, and the copy is discarded right after.
    session.updateDraft({ title: 'The saved version' })
    session.discardRecoveryCopy()
    await drain()
    expect(await storedValues(backend)).toEqual([])
  })

  test('a write that was due when the copy was discarded does not put it back', async () => {
    const backend = memoryCopyBackend()
    const { store } = storeOn(backend)
    const session = await openStored(store)
    session.updateDraft({ title: 'Written' })
    await advance(COPY_WRITE_INTERVAL_MS)
    session.updateDraft({ title: 'Due in a second' })
    session.discardRecoveryCopy()
    await advance(COPY_WRITE_INTERVAL_MS * 2)
    expect(await storedValues(backend)).toEqual([])
    expect(session.getSnapshot().onDevice).toBe(false)
  })

  test('the request that was in flight, failing after the discard: the text it holds is copied again', async () => {
    const backend = memoryCopyBackend()
    const { store, fake } = storeOn(backend)
    const session = await openStored(store)
    session.updateDraft({ title: 'Sent' })
    await advance(SAVE_DELAY_MS)
    const call = fake.calls[0]
    if (!call) throw new Error('expected a save')
    expect(titlesOf(await storedValues(backend))).toEqual(['Sent'])

    session.discardRecoveryCopy()
    await drain()
    expect(await storedValues(backend)).toEqual([])
    // The save fails: the text is not on the server, and the copy holds it again with its request.
    await call.answer({ kind: 'retry' })
    await drain()
    const stored = await storedValues(backend)
    expect(titlesOf(stored)).toEqual(['Sent'])
    expect(stored[0]?.pendingJson).toBe(JSON.stringify(call.request))
    expect(session.getSnapshot().onDevice).toBe(true)
  })

  test('after a kept answer, a discard lets the next hide write blind again', async () => {
    const backend = memoryCopyBackend()
    const newer = storeOn(backend)
    const older = storeOn(backend)
    const onNewer = await openStored(newer.store, 4)
    const onOlder = await openStored(older.store, 3)
    onNewer.updateDraft({ title: 'Newer tab' })
    await advance(COPY_WRITE_INTERVAL_MS)
    onOlder.updateDraft({ title: 'Older tab' })
    await advance(COPY_WRITE_INTERVAL_MS)
    // Kept: the slot is on a newer base.
    expect(onOlder.getSnapshot().onDevice).toBe(false)

    onOlder.discardRecoveryCopy()
    await drain()
    expect(await storedValues(backend)).toEqual([])
    const write = vi.spyOn(older.copies, 'write')
    onOlder.updateDraft({ title: 'Typed after the discard' })
    older.store.writeCopiesNow()
    expect(write).toHaveBeenCalledOnce()
    expect(write.mock.calls[0]?.[1]).toEqual({ blind: true })
    await drain()
    expect(titlesOf(await storedValues(backend))).toEqual(['Typed after the discard'])
  })

  test('a discard before this page has read the copy leaves it to be read', async () => {
    const backend = memoryCopyBackend()
    await earlierCopy(backend, 'From an earlier page')
    const held = heldReads()
    const { store } = storeOn(backend, held.wrap)
    // A session with changes of its own has its writer while the read goes on (row 11).
    const session = store.open(STORED, copyOf('Stored', 3))
    session.updateDraft({ title: 'Typed here' })
    store.readRecovery(STORED)
    expect(store.recoveryGateOf(STORED)).toBe('unread')
    session.discardRecoveryCopy()
    await drain()
    expect(titlesOf(await storedValues(backend))).toEqual(['From an earlier page'])

    held.release()
    await drain()
    const read = store.recoveryReadOf(STORED)
    expect(read?.kind === 'read' && read.read.kind).toBe('copy')
  })

  test('a discard while another page’s copy blocks this one leaves that copy', async () => {
    const backend = memoryCopyBackend()
    await earlierCopy(backend, 'Another page’s')
    const before = await storedValues(backend)
    const held = heldReads()
    const { store } = storeOn(backend, held.wrap)
    store.readRecovery(STORED)
    await advance(COPY_READ_BOUND_MS)
    const session = store.open(STORED, copyOf('Stored', 3))
    session.updateDraft({ title: 'Typed before the read' })
    held.release()
    await drain()
    expect(store.recoveryGateOf(STORED)).toBe('blocked')

    session.discardRecoveryCopy()
    await drain()
    expect(await storedValues(backend)).toEqual(before)
  })
})
