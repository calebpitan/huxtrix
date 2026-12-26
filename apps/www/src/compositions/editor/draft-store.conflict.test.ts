// The conflict's three choices (#72) through the real store and queue, with the fake transport.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { COPY_UPDATED_AT, conflictWith, savedCopy, storedBody } from '../../../test/draft-conflict'
import { bodyOf, createFakeSaving } from '../../../test/draft-saving'
import { keepBothOffer } from './conflict-copy'
import {
  REQUEST_TIMEOUT_MS,
  RETRY_MAX_MS,
  SAVE_DELAY_MS,
  SAVE_MAX_WAIT_MS,
} from './draft-save-queue'
import {
  type Draft,
  type DraftCopy,
  type DraftSavedEvent,
  DraftSession,
  DraftStore,
  initialDraft,
} from './draft-store'
import { copyFromSaved } from './loaded-draft'

const ID = '01JF0000000000000000000000'

function copy(draft: Partial<Draft>, revision: number): DraftCopy {
  return {
    draft: { ...initialDraft, ...draft },
    revision,
    stored: { coverAssetId: null, media: [] },
    bodyIssue: null,
  }
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

/** A draft loaded at revision 4, edited here, whose save met a copy saved elsewhere at 5. */
async function conflicted(saved = savedCopy(ID)) {
  const fake = createFakeSaving()
  const lock = { held: false }
  const store = new DraftStore({ isLocked: () => lock.held })
  store.enableSaving(fake.saving)
  const events: DraftSavedEvent[] = []
  store.subscribeSaved((event) => events.push(event))
  const session = store.open(ID, copy({ title: 'Mine', body: bodyOf('My text') }, 4))
  session.updateDraft({ title: 'Mine, edited' })
  await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
  const first = fake.calls[0]
  if (!first) throw new Error('No save was sent')
  await first.answer(conflictWith(saved))
  return { ...fake, store, session, events, saved, lock }
}

describe('while the conflict stands', () => {
  test('the queue is stopped with the saved copy, and nothing is sent, whatever the timers do', async () => {
    const { session, calls, saved } = await conflicted()

    expect(session.getSnapshot().save).toMatchObject({
      phase: 'stopped',
      reason: 'conflict',
      conflict: saved,
    })
    session.updateDraft({ subtitle: 'Typed while the dialog is open' })
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    expect(calls).toHaveLength(1)
  })

  test('a copy holding exactly what this draft holds is settled at once: no stop, one rebase, no request', async () => {
    const same = savedCopy(ID, {
      revision: 7,
      title: 'Mine, edited',
      body: storedBody('My text'),
    })
    const { session, calls, record } = await conflicted(same)

    expect(session.getSnapshot().save).toMatchObject({ phase: 'saved', revision: 7 })
    expect(session.getSnapshot().save?.reason).toBeUndefined()
    expect(session.getSnapshot().revision).toBe(7)
    expect(record.get(ID)).toEqual({ revision: 7, unsettled: false })
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    expect(calls).toHaveLength(1)

    // The next edit is saved on the copy's revision, with only what changed.
    session.updateDraft({ subtitle: 'Then this' })
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(calls[1]?.request).toMatchObject({ baseRevision: 7, changes: { subtitle: 'Then this' } })
  })
})

describe('Keep this version', () => {
  test('saves what differs from the saved copy, on its revision: one ordinary save', async () => {
    const { session, calls, applied, record } = await conflicted()

    const result = session.keepThisVersion(savedCopy(ID))
    await vi.advanceTimersByTimeAsync(0)
    const save = calls[1]
    expect(save?.request.baseRevision).toBe(5)
    expect(save?.request.changes).toEqual({
      title: 'Mine, edited',
      body: [{ type: 'p', children: [{ text: 'My text' }] }],
    })
    expect(record.get(ID)?.unsettled).toBe(true)

    await save?.answer(applied(save.request))
    await expect(result).resolves.toEqual({ ok: true })
    expect(session.getSnapshot()).toMatchObject({ revision: 6, save: { phase: 'saved' } })
    expect(calls).toHaveLength(2)
  })

  test('s17: once the queue has saved past the copy, Keep this version with it again is a plain flush', async () => {
    const { session, calls, applied } = await conflicted()
    const saved = savedCopy(ID)
    const first = session.keepThisVersion(saved)
    await vi.advanceTimersByTimeAsync(0)
    const save = calls[1]
    await save?.answer(applied(save.request))
    await expect(first).resolves.toEqual({ ok: true })
    expect(session.getSnapshot().revision).toBe(6)

    // The same copy again (a second press of a dialog drawn before it closed): nothing is unsaved.
    await expect(session.keepThisVersion(saved)).resolves.toEqual({ ok: true })
    await vi.advanceTimersByTimeAsync(SAVE_MAX_WAIT_MS)

    expect(session.getSnapshot().revision).toBe(6)
    expect(calls).toHaveLength(2)
    expect(calls.some((call) => call.request.baseRevision === 5 && call !== save)).toBe(false)
  })

  test('a second conflict answers stopped and holds the newer copy', async () => {
    const { session, calls } = await conflicted()
    const newer = savedCopy(ID, { revision: 6, title: 'Changed again elsewhere' })

    const result = session.keepThisVersion(savedCopy(ID))
    await vi.advanceTimersByTimeAsync(0)
    await calls[1]?.answer(conflictWith(newer))

    await expect(result).resolves.toEqual({ ok: false, reason: 'stopped', stop: 'conflict' })
    expect(session.getSnapshot().save).toMatchObject({ reason: 'conflict', conflict: newer })
  })

  test('offline: answers offline and sends nothing; trying again online saves', async () => {
    const { session, calls, online, goOnline, applied } = await conflicted()
    online.value = false

    await expect(session.keepThisVersion(savedCopy(ID))).resolves.toEqual({
      ok: false,
      reason: 'offline',
    })
    expect(calls).toHaveLength(1)

    await goOnline()
    const again = session.keepThisVersion(savedCopy(ID))
    await vi.advanceTimersByTimeAsync(0)
    const save = calls.at(-1)
    expect(save?.request.baseRevision).toBe(5)
    await save?.answer(applied(save.request))
    await expect(again).resolves.toEqual({ ok: true })
  })
})

describe('Use the saved copy', () => {
  test('the draft becomes the copy, nothing is sent, the list learns it, and the next edit saves on it', async () => {
    const { session, calls, events, record, saved } = await conflicted()
    const before = session.getSnapshot().contentEpoch

    await session.replaceWithCopy(copyFromSaved(saved), saved.updatedAt)

    const snapshot = session.getSnapshot()
    expect(snapshot).toMatchObject({ revision: 5, draft: { title: 'Saved title' }, save: null })
    expect(snapshot.contentEpoch).toBe(before + 1)
    expect(session.hasUnsavedChanges).toBe(false)
    expect(record.get(ID)).toEqual({ revision: 5, unsettled: false })
    expect(events.at(-1)).toEqual({
      id: ID,
      revision: 5,
      created: false,
      title: 'Saved title',
      type: 'article',
      savedAt: COPY_UPDATED_AT,
    })
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    expect(calls).toHaveLength(1)

    session.updateDraft({ subtitle: 'Typed on the copy' })
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(calls[1]?.request).toMatchObject({
      baseRevision: 5,
      changes: { subtitle: 'Typed on the copy' },
    })
  })

  test('an edit never raises the content epoch', async () => {
    const { session } = await conflicted()
    const before = session.getSnapshot().contentEpoch
    session.updateDraft({ title: 'An edit' })
    session.setContent(bodyOf('More'))
    expect(session.getSnapshot().contentEpoch).toBe(before)
  })

  test('a copy this editor cannot open ends as a fresh load of it: the unreadable notice, no queue', async () => {
    const newer = savedCopy(ID, { bodyFormat: 99 })
    const { session } = await conflicted(newer)

    await session.replaceWithCopy(copyFromSaved(newer), newer.updatedAt)

    expect(session.getSnapshot()).toMatchObject({ bodyIssue: 'unreadable', revision: 5 })
    expect(session.saveQueue).toBeNull()
    session.updateDraft({ title: 'Typed anyway' })
    expect(session.saveQueue).toBeNull()
  })
})

describe('Keep both', () => {
  const withImage = () =>
    savedCopy(ID, {
      title: 'Saved title',
      body: [...storedBody('Saved text'), { type: 'img', assetId: 'A1', children: [{ text: '' }] }],
      coverAssetId: '01JFCOVER00000000000000000',
      tags: ['tag'],
    })

  function offerOf(saved: ReturnType<typeof savedCopy>) {
    const offer = keepBothOffer(saved)
    if (!offer.offered) throw new Error('Keep both is not offered')
    return offer.fields
  }

  test('the saved copy becomes a new draft without its images, then this version is saved here', async () => {
    const saved = withImage()
    const { store, session, calls, applied, events } = await conflicted(saved)

    const result = store.keepBoth(session, saved, offerOf(saved))
    await vi.advanceTimersByTimeAsync(0)
    const first = calls[1]
    expect(first?.request).toMatchObject({ id: '01JFNEW0000000000000000001', baseRevision: 0 })
    expect(first?.request.changes).toEqual({
      type: 'article',
      title: 'Copy of Saved title',
      subtitle: '',
      body: [{ type: 'p', children: [{ text: 'Saved text' }] }],
      spaceId: null,
      tags: ['tag'],
      visibility: 'everyone',
      rewardsEnabled: true,
      // A first save writes every field: the copy goes with no cover and an empty gallery.
      coverAssetId: null,
      media: [],
    })
    expect(calls).toHaveLength(2)

    await first?.answer(applied(first.request))
    expect(events.at(-1)).toMatchObject({ id: '01JFNEW0000000000000000001', created: true })
    // Done once the copy is saved: this version is then saved as Keep this version saves it.
    await expect(result).resolves.toEqual({ ok: true, copyId: '01JFNEW0000000000000000001' })
    const second = calls[2]
    expect(second?.request).toMatchObject({ id: ID, baseRevision: 5 })
    await second?.answer(applied(second.request))

    expect(session.getSnapshot()).toMatchObject({ revision: 6, draft: { title: 'Mine, edited' } })
    // Nothing of the copy is left in the store.
    expect(store.holds('01JFNEW0000000000000000001')).toBe(false)
  })

  test('once step 1 is saved, this version saves on the ordinary queue: offline, it waits for online', async () => {
    const saved = withImage()
    const { store, session, calls, applied, online, goOnline } = await conflicted(saved)

    const first = store.keepBoth(session, saved, offerOf(saved))
    await vi.advanceTimersByTimeAsync(0)
    online.value = false
    await calls[1]?.answer(applied(calls[1].request))
    await expect(first).resolves.toMatchObject({ ok: true })
    expect(calls).toHaveLength(2)
    expect(session.getSnapshot().save).toMatchObject({ phase: 'offline' })

    // Back online, the queue sends this version on the copy's revision, and never the copy again.
    await goOnline()
    expect(calls).toHaveLength(3)
    const last = calls[2]
    expect(last?.request).toMatchObject({ id: ID, baseRevision: 5 })
    await last?.answer(applied(last.request))
    expect(calls.filter((call) => call.request.baseRevision === 0)).toHaveLength(1)
    expect(session.getSnapshot().save).toMatchObject({ phase: 'saved', revision: 6 })
  })

  test('a refused step 1 (the draft limit) answers its reason, and the original is not written', async () => {
    const saved = withImage()
    const { store, session, calls } = await conflicted(saved)

    const result = store.keepBoth(session, saved, offerOf(saved))
    await vi.advanceTimersByTimeAsync(0)
    await calls[1]?.answer({ kind: 'refused', reason: 'draft-limit-reached' })

    await expect(result).resolves.toEqual({
      ok: false,
      reason: 'stopped',
      stop: 'draft-limit-reached',
    })
    expect(calls).toHaveLength(2)
    expect(session.getSnapshot().save).toMatchObject({ reason: 'conflict' })

    // Nothing was applied: the next try is a new first save.
    void store.keepBoth(session, saved, offerOf(saved))
    await vi.advanceTimersByTimeAsync(0)
    expect(calls[2]?.request).toMatchObject({ baseRevision: 0 })
    expect(calls[2]?.request.saveId).not.toBe(calls[1]?.request.saveId)
    // The refused copy is dropped: the next try is a draft of its own, at a new id.
    expect(calls[2]?.request.id).not.toBe(calls[1]?.request.id)
  })

  test('a failed step 1 is sent again, as the same request, when the author tries again', async () => {
    const saved = withImage()
    const { store, session, calls, applied } = await conflicted(saved)

    const result = store.keepBoth(session, saved, offerOf(saved))
    await vi.advanceTimersByTimeAsync(0)
    await calls[1]?.answer({ kind: 'retry' })
    await expect(result).resolves.toEqual({ ok: false, reason: 'failed' })

    const again = store.keepBoth(session, saved, offerOf(saved))
    await vi.advanceTimersByTimeAsync(0)
    const retried = calls[2]
    expect(retried?.request).toEqual(calls[1]?.request)
    await retried?.answer(applied(retried.request))
    await expect(again).resolves.toMatchObject({ ok: true })
    const second = calls[3]
    expect(second?.request).toMatchObject({ id: ID, baseRevision: 5 })
  })
})

test('D1: two Keep both calls for one conflict make one copy, one after another or at once', async () => {
  const saved = savedCopy(ID, { title: 'Saved title', body: storedBody('Saved text') })
  const offer = keepBothOffer(saved)
  if (!offer.offered) throw new Error('Keep both is not offered')
  const { store, session, calls, applied } = await conflicted(saved)

  const first = store.keepBoth(session, saved, offer.fields)
  const together = store.keepBoth(session, saved, offer.fields)
  await vi.advanceTimersByTimeAsync(0)
  await calls[1]?.answer(applied(calls[1].request))
  const copyId = calls[1]?.request.id
  await expect(first).resolves.toEqual({ ok: true, copyId })
  await expect(together).resolves.toEqual({ ok: true, copyId })

  await expect(store.keepBoth(session, saved, offer.fields)).resolves.toEqual({ ok: true, copyId })
  await vi.advanceTimersByTimeAsync(0)
  expect(calls.filter((call) => call.request.baseRevision === 0)).toHaveLength(1)
})

describe('a pending Keep both copy is sent only by a press (#72 B2)', () => {
  const withText = () => savedCopy(ID, { title: 'Saved title', body: storedBody('Saved text') })
  function offerOf(saved: ReturnType<typeof savedCopy>) {
    const offer = keepBothOffer(saved)
    if (!offer.offered) throw new Error('Keep both is not offered')
    return offer.fields
  }
  /** Far past every delay and backoff of the ordinary queue */
  const longAfter = () => vi.advanceTimersByTimeAsync(SAVE_MAX_WAIT_MS + RETRY_MAX_MS * 4)
  const copySaves = <T extends { request: { baseRevision: number } }>(calls: T[]) =>
    calls.filter((call) => call.request.baseRevision === 0)

  // The copies whose queue was disposed: the Keep both copies, by their minted ids. The spy calls
  // through, and keeps each call's `this`.
  let disposals: ReturnType<typeof spyOnDisposals>
  const spyOnDisposals = () => vi.spyOn(DraftSession.prototype, 'disposeQueue')
  beforeEach(() => {
    disposals = spyOnDisposals()
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })
  const disposedCopies = () => [
    ...new Set(
      disposals.mock.contexts
        .map((session) => (session instanceof DraftSession ? session.key : null))
        .filter((key): key is string => typeof key === 'string' && key.startsWith('01JFNEW')),
    ),
  ]

  /** Keep both pressed once, and its step 1 failed with no answer */
  async function failedStepOne() {
    const saved = withText()
    const conflict = await conflicted(saved)
    const result = conflict.store.keepBoth(conflict.session, saved, offerOf(saved))
    await vi.advanceTimersByTimeAsync(0)
    await conflict.calls[1]?.answer({ kind: 'retry' })
    await expect(result).resolves.toEqual({ ok: false, reason: 'failed' })
    return conflict
  }

  test('P3: a failed step 1 is not sent again on its own; Keep this version then makes no copy', async () => {
    const { session, calls, applied, events, saved } = await failedStepOne()
    await longAfter()
    expect(calls).toHaveLength(2)

    const kept = session.keepThisVersion(saved)
    await vi.advanceTimersByTimeAsync(0)
    expect(calls).toHaveLength(3)
    expect(calls[2]?.request).toMatchObject({ id: ID, baseRevision: 5 })
    await calls[2]?.answer(applied(calls[2].request))
    await expect(kept).resolves.toEqual({ ok: true })

    await longAfter()
    expect(copySaves(calls)).toHaveLength(1)
    expect(events.some((event) => event.created)).toBe(false)
    expect(disposedCopies()).toEqual([calls[1]?.request.id])
  })

  test('P4: an offline step 1 is not sent when the browser is back online; Use the saved copy then makes no copy', async () => {
    const saved = withText()
    const { store, session, calls, online, goOnline, events } = await conflicted(saved)
    online.value = false
    await expect(store.keepBoth(session, saved, offerOf(saved))).resolves.toEqual({
      ok: false,
      reason: 'offline',
    })
    expect(calls).toHaveLength(1)

    await goOnline()
    await longAfter()
    expect(calls).toHaveLength(1)

    await expect(session.replaceWithCopy(copyFromSaved(saved), COPY_UPDATED_AT)).resolves.toEqual({
      ok: true,
    })
    await goOnline()
    await longAfter()
    expect(calls).toHaveLength(1)
    expect(events.some((event) => event.created)).toBe(false)
    expect(disposedCopies()).toHaveLength(1)
  })

  test('an offline step 1 pressed again once online sends it then', async () => {
    const saved = withText()
    const { store, session, calls, online } = await conflicted(saved)
    online.value = false
    await store.keepBoth(session, saved, offerOf(saved))
    online.value = true

    void store.keepBoth(session, saved, offerOf(saved))
    await vi.advanceTimersByTimeAsync(0)
    expect(copySaves(calls)).toHaveLength(1)
  })

  test('C4: a step 1 that never answers ends at the request’s own timeout, and is not sent again', async () => {
    const saved = withText()
    const { store, session, calls } = await conflicted(saved)
    const result = store.keepBoth(session, saved, offerOf(saved))
    await vi.advanceTimersByTimeAsync(0)
    expect(calls).toHaveLength(2)

    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS)
    await expect(result).resolves.toMatchObject({ ok: false })
    await longAfter()
    expect(calls).toHaveLength(2)

    // The next press sends the same request.
    void store.keepBoth(session, saved, offerOf(saved))
    await vi.advanceTimersByTimeAsync(0)
    expect(calls[2]?.request).toEqual(calls[1]?.request)
  })

  test('C2: the store’s flush on pagehide, and its leave checks, do not reach the pending copy', async () => {
    const { store, session, calls } = await failedStepOne()
    const unsaved = store.hasUnsavedWork()

    await store.flushAll({ timeoutMs: 1000 })
    await longAfter()
    expect(copySaves(calls)).toHaveLength(1)
    // Only this draft's own conflict counts: its stopped change.
    expect(store.hasUnsavedWork()).toBe(unsaved)
    expect(store.leaveRisk('navigate')).toBe(session.leaveRisk('navigate'))
    expect(store.leaveRisk('close')).toBe(session.leaveRisk('close'))
  })

  test('C2: leaving the create routes abandons the pending copy: nothing of it is sent, and no next store holds it', async () => {
    const { store, calls, goOnline } = await failedStepOne()
    const copyId = calls[1]?.request.id ?? ''

    store.disableSaving(60_000)
    expect(disposedCopies()).toEqual([copyId])
    await goOnline()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(copySaves(calls)).toHaveLength(1)
    expect(store.holds(copyId)).toBe(false)
  })

  /** How many times the copy `id`'s queue was disposed */
  const disposalsOf = (id: string) =>
    disposals.mock.contexts.filter(
      (session) => session instanceof DraftSession && session.key === id,
    ).length

  test('s7: a copy abandoned as its step 1 is answered stops there: disposed, and no step 2', async () => {
    const saved = withText()
    const { store, session, calls, applied } = await conflicted(saved)
    const result = store.keepBoth(session, saved, offerOf(saved))
    await vi.advanceTimersByTimeAsync(0)
    const stepOne = calls[1]
    if (!stepOne) throw new Error('No step 1')

    // Abandoned in the moment between step 1's answer and Keep both going on: as the copy's save
    // is taken in (a listener runs then, synchronously), and before the request's abort can help.
    store.subscribeSaved((event) => {
      if (event.created) store.abandonKeptCopy(session)
    })
    await stepOne.answer(applied(stepOne.request))

    await expect(result).resolves.toEqual({ ok: false, reason: 'disposed' })
    await longAfter()
    // Nothing of this version was saved on the copy's revision: no step 2.
    expect(calls.filter((call) => call.request.id === ID)).toHaveLength(1)
    expect(calls).toHaveLength(2)
  })

  test('s9, s10: a finished Keep both leaves nothing pending: its copy’s queue is disposed once, and the next conflict’s copy is a new one', async () => {
    const saved = withText()
    const { store, session, calls, applied } = await conflicted(saved)
    const result = store.keepBoth(session, saved, offerOf(saved))
    await vi.advanceTimersByTimeAsync(0)
    const stepOne = calls[1]
    if (!stepOne) throw new Error('No step 1')
    const copyId = stepOne.request.id
    await stepOne.answer(applied(stepOne.request))
    await expect(result).resolves.toEqual({ ok: true, copyId })
    // No live queue is left on the finished copy (s10), and nothing later abandons it again (s9).
    expect(disposalsOf(copyId)).toBe(1)
    const stepTwo = calls[2]
    expect(stepTwo?.request).toMatchObject({ id: ID, baseRevision: 5 })
    await stepTwo?.answer(conflictWith(savedCopy(ID, { revision: 7, title: 'Later' })))

    // A second conflict on the same session: a new copy, and the finished one is left alone.
    const later = savedCopy(ID, { revision: 7, title: 'Later', body: storedBody('Later') })
    void store.keepBoth(session, later, offerOf(later))
    await vi.advanceTimersByTimeAsync(0)
    const next = calls.at(-1)
    expect(next?.request).toMatchObject({ baseRevision: 0 })
    expect(next?.request.id).not.toBe(copyId)
    await longAfter()
    expect(disposalsOf(copyId)).toBe(1)
    expect(copySaves(calls).filter((call) => call.request.id === copyId)).toHaveLength(1)
  })

  test('s13: dropping a session abandons its pending copy: its queue is disposed, and nothing of it is sent', async () => {
    const { store, calls, goOnline } = await failedStepOne()
    const copyId = calls[1]?.request.id ?? ''

    const paused = await store.pauseSaving(ID)
    paused.drop()

    expect(disposedCopies()).toEqual([copyId])
    await goOnline()
    await longAfter()
    expect(copySaves(calls)).toHaveLength(1)
    // Abandoned, so the store does not abandon it again when saving stops.
    store.disableSaving(60_000)
    expect(disposalsOf(copyId)).toBe(1)
  })

  test('a newer copy abandons the pending one: the next press is a new draft, and the old is never sent', async () => {
    const { store, session, calls, applied } = await failedStepOne()
    const newer = savedCopy(ID, { revision: 6, title: 'Newer title', body: storedBody('Newer') })

    void store.keepBoth(session, newer, offerOf(newer))
    await vi.advanceTimersByTimeAsync(0)
    expect(calls[2]?.request.id).not.toBe(calls[1]?.request.id)
    await calls[2]?.answer(applied(calls[2].request))
    await longAfter()
    expect(copySaves(calls)).toHaveLength(2)
  })
})

describe('while this tab publishes the draft, no choice writes', () => {
  test('Keep this version refuses, and sends nothing', async () => {
    const { session, calls, lock, saved } = await conflicted()
    lock.held = true

    await expect(session.keepThisVersion(saved)).resolves.toEqual({
      ok: false,
      reason: 'publishing',
    })
    await vi.advanceTimersByTimeAsync(60_000)
    expect(calls).toHaveLength(1)
    expect(session.getSnapshot().save).toMatchObject({ reason: 'conflict', revision: 4 })
  })

  test('Use the saved copy checks again once a save in flight has ended, and refuses then', async () => {
    const { session, calls, lock, saved } = await conflicted()
    void session.keepThisVersion(saved)
    await vi.advanceTimersByTimeAsync(0)
    const inFlight = calls[1]
    if (!inFlight) throw new Error('No save in flight')

    const replaced = session.replaceWithCopy(copyFromSaved(saved), saved.updatedAt)
    lock.held = true
    await inFlight.answer({ kind: 'retry' })

    await expect(replaced).resolves.toEqual({ ok: false, reason: 'publishing' })
    expect(session.getSnapshot().draft.title).toBe('Mine, edited')
  })

  test('Use the saved copy refuses, and the draft stays as it is', async () => {
    const { session, lock, saved } = await conflicted()
    lock.held = true
    const before = session.getSnapshot()

    await expect(session.replaceWithCopy(copyFromSaved(saved), saved.updatedAt)).resolves.toEqual({
      ok: false,
      reason: 'publishing',
    })
    expect(session.getSnapshot()).toBe(before)
  })

  test('Keep both refuses, and makes no copy', async () => {
    const { store, session, calls, lock, saved } = await conflicted()
    lock.held = true
    const offer = keepBothOffer(saved)
    if (!offer.offered) throw new Error('Keep both is not offered')

    await expect(store.keepBoth(session, saved, offer.fields)).resolves.toEqual({
      ok: false,
      reason: 'publishing',
    })
    await vi.advanceTimersByTimeAsync(60_000)
    expect(calls).toHaveLength(1)
  })
})
