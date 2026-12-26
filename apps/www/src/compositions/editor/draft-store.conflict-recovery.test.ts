// The conflict's choices with the recovery copy (#72 with #73), through the real store, the real
// copies (in fake-indexeddb) and the fake save transport: row 5 of #73's restores, a copy on an
// older base than the server's, ends with each choice; and Keep both's new draft writes no copy.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { conflictWith, savedCopy, storedBody } from '../../../test/draft-conflict'
import { copyWrite, memoryCopyBackend, rawCopies } from '../../../test/draft-copies'
import { bodyOf, createFakeSaving } from '../../../test/draft-saving'
import { keepBothOffer } from './conflict-copy'
import { type CopyBackend, createDraftCopies } from './draft-copies'
import { COPY_WRITE_INTERVAL_MS } from './draft-copy-writer'
import { SAVE_DELAY_MS, type SaveRequest } from './draft-save-queue'
import { type DraftCopy, DraftStore, initialDraft } from './draft-store'
import { copyFromSaved } from './loaded-draft'

const USER = 'user-a'
const ID = '01JFR0W5000000000000000001'

// IndexedDB (fake-indexeddb) runs on `setImmediate`, which stays real.
beforeEach(() => {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
  })
})
afterEach(() => {
  vi.useRealTimers()
})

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

/** A store of this page load on `backend`, saving through a fake transport */
function storeOn(backend: CopyBackend) {
  const copies = createDraftCopies({ backend, userId: USER, now: () => Date.now() })
  const touched = [
    vi.spyOn(copies, 'write'),
    vi.spyOn(copies, 'remove'),
    vi.spyOn(copies, 'removeIfHolds'),
  ]
  /** Whether this page wrote or removed a copy of `id`, by any call */
  const touchedCopyOf = (id: string) =>
    touched.some((spy) =>
      spy.mock.calls.some(([first]) =>
        typeof first === 'string' ? first === id : first.draftId === id,
      ),
    )
  const store = new DraftStore({ copies })
  const fake = createFakeSaving()
  const onFirstCopy = vi.fn()
  store.enableSaving({ ...fake.saving, onFirstCopy })
  return { store, onFirstCopy, touchedCopyOf, ...fake }
}

/** The server's draft: moved on by another device to revision 5 */
const SERVER: DraftCopy = {
  draft: { ...initialDraft, title: 'Saved title', body: bodyOf('Saved text') },
  revision: 5,
  stored: { coverAssetId: null, media: [] },
  bodyIssue: null,
  images: { images: [], complete: true },
}
const saved = () =>
  savedCopy(ID, { revision: 5, title: 'Saved title', body: storedBody('Saved text') })

/** The ids the browser holds a copy of, for this account */
async function copiedIds(backend: CopyBackend): Promise<string[]> {
  const values = await rawCopies(backend)
  return values.flatMap((value) =>
    typeof value === 'object' && value !== null && 'draftId' in value && 'userId' in value
      ? value.userId === USER && typeof value.draftId === 'string'
        ? [value.draftId]
        : []
      : [],
  )
}

/** The save id of the request the earlier page load left in its copy */
const OLD_SAVE_ID = '01JFEARS1ERPAGE00000000001'

/** The earlier page's save that never got through: a copy is written when a save fails */
const EARLIER_REQUEST: SaveRequest = {
  id: ID,
  baseRevision: 3,
  saveId: OLD_SAVE_ID,
  changes: { title: 'From the copy' },
}

/** A copy that holds a request, as nearly every copy does, and one that holds none */
const COPIES = [
  { holds: 'a request', pending: EARLIER_REQUEST },
  { holds: 'no request', pending: null },
]

/**
 * Row 5: an earlier page load left a copy at base 3 holding "From the copy", and `pending`, the
 * request it had in flight. This load restores it over the server's revision 5, and its save is
 * answered with a conflict.
 */
async function restoredIntoConflict(pending: SaveRequest | null = EARLIER_REQUEST) {
  const backend = memoryCopyBackend()
  const base = copyWrite(ID)
  await createDraftCopies({ backend, userId: USER }).write({
    ...base,
    baseRevision: 3,
    writer: 'an-earlier-page',
    fields: { ...base.fields, type: 'article', title: 'From the copy' },
    bodyJson: JSON.stringify(storedBody('Copied text')),
    pending,
  })
  const page = storeOn(backend)
  page.store.readRecovery(ID)
  await drain()
  const source = { revision: SERVER.revision, read: () => SERVER }
  const session = page.store.open(ID, source)
  expect(page.store.takeRecovery(ID, source)).toBe('restored')
  session.startRestore()
  await drain()

  const restore = page.calls[0]
  expect(restore?.request).toMatchObject({ id: ID, baseRevision: 3 })
  if (pending) expect(restore?.request.saveId).toBe(OLD_SAVE_ID)
  await restore?.answer(conflictWith(saved()))
  await drain()
  // This version is the restored copy's text; the saved copy is the server's.
  expect(session.getSnapshot().save).toMatchObject({ phase: 'stopped', reason: 'conflict' })
  expect(session.getSnapshot().draft.title).toBe('From the copy')
  expect(await copiedIds(backend)).toEqual([ID])
  expect(session.restored).not.toBeNull()
  /** Whether the earlier page's request was sent again after the conflict it met */
  const sentAgain = () => page.calls.slice(1).some((call) => call.request.saveId === OLD_SAVE_ID)
  return { backend, session, sentAgain, ...page }
}

/** The copy of `ID` on the device: its base, its title, and the request it holds */
async function deviceCopy(backend: CopyBackend) {
  const values = await rawCopies(backend)
  const value = values.find(
    (entry): entry is Record<string, unknown> =>
      typeof entry === 'object' && entry !== null && 'draftId' in entry && entry.draftId === ID,
  )
  if (!value) return null
  const pending: unknown =
    typeof value.pendingJson === 'string' ? JSON.parse(value.pendingJson) : null
  return { baseRevision: value.baseRevision, pending }
}

describe('R3: after Use the saved copy, the session is no longer a restored one', () => {
  test('the next change is an ordinary save on the copy’s revision; the earlier page’s request is never sent again, nor copied, and a reload saves with no conflict', async () => {
    const { backend, session, calls, applied, sentAgain } = await restoredIntoConflict()
    const before = calls.length

    await session.replaceWithCopy(copyFromSaved(saved()), saved().updatedAt)
    await drain()
    expect(session.restored).toBeNull()

    // By the timer, on the copy's revision, with a new save id, holding only what changed.
    session.updateDraft({ title: 'Typed after' })
    await advance(SAVE_DELAY_MS)
    expect(calls).toHaveLength(before + 1)
    const save = calls.at(-1)
    expect(save?.request).toMatchObject({ id: ID, baseRevision: 5 })
    expect(save?.request.saveId).not.toBe(OLD_SAVE_ID)
    expect(Object.keys(save?.request.changes ?? {})).toEqual(['title'])
    expect(session.getSnapshot().save).toMatchObject({ unsaved: true })

    // It cannot reach the server: the copy written now holds this save, not the earlier page's.
    await save?.answer({ kind: 'retry' })
    await advance(COPY_WRITE_INTERVAL_MS)
    const copied = await deviceCopy(backend)
    expect(copied).toMatchObject({ baseRevision: 5, pending: { baseRevision: 5 } })
    expect(copied?.pending).not.toMatchObject({ saveId: OLD_SAVE_ID })

    // A reload now restores that copy and saves it with no conflict.
    const reload = storeOn(backend)
    reload.store.readRecovery(ID)
    await drain()
    const source = { revision: SERVER.revision, read: () => SERVER }
    const reopened = reload.store.open(ID, source)
    expect(reload.store.takeRecovery(ID, source)).toBe('restored')
    reopened.startRestore()
    await drain()
    const resent = reload.calls[0]
    expect(resent?.request).toMatchObject({ baseRevision: 5, changes: { title: 'Typed after' } })
    expect(resent?.request.saveId).not.toBe(OLD_SAVE_ID)
    await resent?.answer(applied(resent.request))
    await drain()
    expect(reopened.getSnapshot().save).toMatchObject({ phase: 'saved', unsaved: false })
    expect(reload.calls.some((call) => call.request.saveId === OLD_SAVE_ID)).toBe(false)

    // This page: a flush (Save draft, leaving, Publish) sends this save, and it is saved.
    const flushed = session.flush({ timeoutMs: 1000 })
    await drain()
    const last = calls.at(-1)
    expect(last?.request.saveId).not.toBe(OLD_SAVE_ID)
    if (last) await last.answer(applied(last.request))
    await expect(flushed).resolves.toMatchObject({ ok: true })
    expect(session.getSnapshot().save).toMatchObject({ unsaved: false })
    expect(sentAgain()).toBe(false)
  })
})

describe.each(COPIES)(
  'J2c: a restored copy holding $holds that meets a newer saved copy ends with each choice',
  ({ pending }) => {
    test('J2a: Use the saved copy removes the copy: a reload shows the saved copy, and the next failing save writes one again', async () => {
      const { backend, session, calls, sentAgain } = await restoredIntoConflict(pending)

      await session.replaceWithCopy(copyFromSaved(saved()), saved().updatedAt)
      await drain()

      expect(await copiedIds(backend)).toEqual([])
      expect(session.getSnapshot().onDevice).toBe(false)

      // A reload: a new page load finds no copy, so it neither restores nor meets the conflict.
      const reload = storeOn(backend)
      reload.store.readRecovery(ID)
      await drain()
      const source = { revision: SERVER.revision, read: () => SERVER }
      reload.store.open(ID, source)
      expect(reload.store.takeRecovery(ID, source)).toBe('none')
      expect(reload.calls).toHaveLength(0)

      // This page: the next keystroke, with a save that cannot reach the server, is copied again.
      session.updateDraft({ title: 'Typed after' })
      await advance(SAVE_DELAY_MS)
      const failing = calls.at(-1)
      expect(failing?.request).toMatchObject({ id: ID, baseRevision: 5 })
      await failing?.answer({ kind: 'retry' })
      await advance(COPY_WRITE_INTERVAL_MS)
      expect(await copiedIds(backend)).toEqual([ID])
      expect(sentAgain()).toBe(false)
    })

    test('Keep this version: saved at the new revision, and the copy goes once it is saved', async () => {
      const { backend, session, calls, applied, sentAgain } = await restoredIntoConflict(pending)

      const kept = session.keepThisVersion(saved())
      await drain()
      const save = calls.at(-1)
      expect(save?.request).toMatchObject({ id: ID, baseRevision: 5 })
      expect(save?.request.changes).toMatchObject({ title: 'From the copy' })
      expect(await copiedIds(backend)).toEqual([ID])

      await save?.answer(applied(save.request))
      await expect(kept).resolves.toEqual({ ok: true })
      await advance(COPY_WRITE_INTERVAL_MS)
      expect(await copiedIds(backend)).toEqual([])
      expect(sentAgain()).toBe(false)
    })

    test('J2b: Keep both: the saved copy is the new draft, which writes no copy; this version is saved, and its copy goes', async () => {
      const { backend, store, session, calls, applied, onFirstCopy, touchedCopyOf, sentAgain } =
        await restoredIntoConflict(pending)
      const offer = keepBothOffer(saved())
      if (!offer.offered) throw new Error('Keep both is not offered')

      const result = store.keepBoth(session, saved(), offer.fields)
      await drain()
      const stepOne = calls.at(-1)
      expect(stepOne?.request).toMatchObject({ baseRevision: 0 })
      const copyId = stepOne?.request.id ?? ''
      expect(copyId).not.toBe(ID)
      await advance(COPY_WRITE_INTERVAL_MS)
      // The new draft is the server's text, sent by step 1 alone: never copied to the browser.
      expect(await copiedIds(backend)).toEqual([ID])

      await stepOne?.answer(applied(stepOne.request))
      await expect(result).resolves.toEqual({ ok: true, copyId })
      await drain()
      const stepTwo = calls.at(-1)
      expect(stepTwo?.request).toMatchObject({ id: ID, baseRevision: 5 })
      await stepTwo?.answer(applied(stepTwo.request))
      await advance(COPY_WRITE_INTERVAL_MS)

      expect(await copiedIds(backend)).toEqual([])
      expect(onFirstCopy).not.toHaveBeenCalled()
      // The author opens the new draft in this tab: this page reads its copy (there is none). The
      // new draft's first session had no copy writer, so nothing waiting on that read writes or
      // removes a copy of it.
      store.readRecovery(copyId)
      await drain()
      expect(touchedCopyOf(copyId)).toBe(false)
      // The spies do see this draft's copy, written and removed.
      expect(touchedCopyOf(ID)).toBe(true)
      expect(sentAgain()).toBe(false)
    })
  },
)

describe('J2b: the Keep both copy writes no recovery copy', () => {
  test('a step 1 that fails, waits, and is then abandoned leaves no copy of a draft that does not exist', async () => {
    const { backend, store, session, calls, onFirstCopy, touchedCopyOf } =
      await restoredIntoConflict()
    const offer = keepBothOffer(saved())
    if (!offer.offered) throw new Error('Keep both is not offered')

    const result = store.keepBoth(session, saved(), offer.fields)
    await drain()
    const stepOne = calls.at(-1)
    const copyId = stepOne?.request.id ?? ''
    await stepOne?.answer({ kind: 'retry' })
    await expect(result).resolves.toEqual({ ok: false, reason: 'failed' })
    await advance(COPY_WRITE_INTERVAL_MS * 10)
    expect(await copiedIds(backend)).not.toContain(copyId)

    store.abandonKeptCopy(session)
    await advance(COPY_WRITE_INTERVAL_MS * 10)
    expect(await copiedIds(backend)).not.toContain(copyId)
    expect(onFirstCopy).not.toHaveBeenCalled()
    expect(touchedCopyOf(copyId)).toBe(false)
  })

  test('N1: binding a writer gives the kept copy’s session none either', async () => {
    const { store, session, calls, touchedCopyOf } = await restoredIntoConflict()
    const offer = keepBothOffer(saved())
    if (!offer.offered) throw new Error('Keep both is not offered')

    const result = store.keepBoth(session, saved(), offer.fields)
    await drain()
    const stepOne = calls.at(-1)
    const copyId = stepOne?.request.id ?? ''
    await stepOne?.answer({ kind: 'retry' })
    await expect(result).resolves.toEqual({ ok: false, reason: 'failed' })

    // As a session taken over from the handover is given one (`bindWriter`).
    const kept = store.keptCopyOf(session)
    if (!kept) throw new Error('expected the kept copy')
    kept.bindWriter()
    // This page reads that id's copy: a writer it had been given would act on the open gate now.
    store.readRecovery(copyId)
    await drain()
    kept.discardRecoveryCopy()
    await drain()
    expect(touchedCopyOf(copyId)).toBe(false)
  })
})
