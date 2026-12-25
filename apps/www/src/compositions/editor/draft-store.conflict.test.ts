// The conflict's three choices (#72) through the real store and queue, with the fake transport.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { COPY_UPDATED_AT, conflictWith, savedCopy, storedBody } from '../../../test/draft-conflict'
import { bodyOf, createFakeSaving } from '../../../test/draft-saving'
import { keepBothOffer } from './conflict-copy'
import { SAVE_DELAY_MS } from './draft-save-queue'
import {
  type Draft,
  type DraftCopy,
  type DraftSavedEvent,
  DraftStore,
  initialDraft,
} from './draft-store'
import { copyFromLoaded } from './loaded-draft'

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

    await session.replaceWithCopy(copyFromLoaded(saved), saved.updatedAt)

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

    await session.replaceWithCopy(copyFromLoaded(newer), newer.updatedAt)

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
    })
    expect(calls).toHaveLength(2)

    await first?.answer(applied(first.request))
    expect(events.at(-1)).toMatchObject({ id: '01JFNEW0000000000000000001', created: true })
    const second = calls[2]
    expect(second?.request).toMatchObject({ id: ID, baseRevision: 5 })
    await second?.answer(applied(second.request))

    await expect(result).resolves.toEqual({ ok: true, copyId: '01JFNEW0000000000000000001' })
    expect(session.getSnapshot()).toMatchObject({ revision: 6, draft: { title: 'Mine, edited' } })
    // Nothing of the copy is left in the store.
    expect(store.holds('01JFNEW0000000000000000001')).toBe(false)
  })

  test('trying again after step 2 failed makes no second copy', async () => {
    const saved = withImage()
    const { store, session, calls, applied, online, goOnline } = await conflicted(saved)

    const first = store.keepBoth(session, saved, offerOf(saved))
    await vi.advanceTimersByTimeAsync(0)
    online.value = false
    await calls[1]?.answer(applied(calls[1].request))
    await expect(first).resolves.toMatchObject({ ok: false, reason: 'offline' })
    expect(calls).toHaveLength(2)

    // Back online, the queue sends this version on the copy's revision; trying again waits for it.
    await goOnline()
    const again = store.keepBoth(session, saved, offerOf(saved))
    await vi.advanceTimersByTimeAsync(0)
    const firstSaves = calls.filter((call) => call.request.baseRevision === 0)
    expect(firstSaves).toHaveLength(1)
    expect(calls).toHaveLength(3)
    const last = calls[2]
    expect(last?.request).toMatchObject({ id: ID, baseRevision: 5 })
    await last?.answer(applied(last.request))
    await expect(again).resolves.toMatchObject({ ok: true })
    expect(calls).toHaveLength(3)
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
    const second = calls[3]
    expect(second?.request).toMatchObject({ id: ID, baseRevision: 5 })
    await second?.answer(applied(second.request))
    await expect(again).resolves.toMatchObject({ ok: true })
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

    const replaced = session.replaceWithCopy(copyFromLoaded(saved), saved.updatedAt)
    lock.held = true
    await inFlight.answer({ kind: 'retry' })

    await expect(replaced).resolves.toEqual({ ok: false, reason: 'publishing' })
    expect(session.getSnapshot().draft.title).toBe('Mine, edited')
  })

  test('Use the saved copy refuses, and the draft stays as it is', async () => {
    const { session, lock, saved } = await conflicted()
    lock.held = true
    const before = session.getSnapshot()

    await expect(session.replaceWithCopy(copyFromLoaded(saved), saved.updatedAt)).resolves.toEqual({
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
