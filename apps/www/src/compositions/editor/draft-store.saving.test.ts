import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { SAVED_AT, bodyOf, createFakeSaving, settleTimers } from '../../../test/draft-saving'
import { REQUEST_TIMEOUT_MS, RETRY_MAX_MS, SAVE_DELAY_MS } from './draft-save-queue'
import {
  type Draft,
  type DraftCopy,
  type DraftHandover,
  DraftStore,
  initialDraft,
  isDraftOpenable,
} from './draft-store'
import { SAVED_FIELDS } from './saved-fields'
import { decideCopy } from './saved-revisions'

const ID = '01JF0000000000000000000000'
const OTHER = '01JF0000000000000000000001'

function copy(draft: Partial<Draft>, revision: number, extra: Partial<DraftCopy> = {}): DraftCopy {
  return {
    draft: { ...initialDraft, ...draft },
    revision,
    stored: { coverAssetId: null, media: [] },
    bodyIssue: null,
    ...extra,
  }
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

function savingStore(options?: Parameters<typeof createFakeSaving>[0]) {
  const fake = createFakeSaving(options)
  const store = new DraftStore()
  store.enableSaving(fake.saving)
  return { store, ...fake }
}

describe('the queue belongs to the session', () => {
  test('no queue until a saved field changes; the mode makes none, a cover does', () => {
    const { store } = savingStore()
    const session = store.open(null)

    session.toggleMode()
    expect(session.saveQueue).toBeNull()

    session.updateDraft({ cover: { uploadId: 'up-cover', replaces: null } })
    expect(session.saveQueue).not.toBeNull()
  })

  test('a gallery makes a queue too', () => {
    const { store } = savingStore()
    const session = store.open(null)
    session.updateDraft({ media: [{ uploadId: 'up-one' }] })
    expect(session.saveQueue).not.toBeNull()
  })

  test('a write that leaves a saved field as it was makes no queue', () => {
    const { store } = savingStore()
    const session = store.open(ID, copy({ title: 'Same', tags: ['a'] }, 2))

    session.updateDraft({ title: 'Same', tags: ['a'] })

    expect(session.saveQueue).toBeNull()
  })

  test('with saving not enabled (the server), no session ever makes a queue', () => {
    const session = new DraftStore().open(null)
    session.updateDraft({ title: 'A title' })
    expect(session.saveQueue).toBeNull()
  })

  test('a new draft is saved under an id minted once, then is filed under it', async () => {
    const { store, calls, applied, onCreated } = savingStore()
    const session = store.open(null)

    session.updateDraft({ title: 'First' })
    session.setContent(bodyOf('Words'))
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)

    expect(calls).toHaveLength(1)
    const [first] = calls
    expect(first?.request).toMatchObject({ id: '01JFNEW0000000000000000001', baseRevision: 0 })
    // A first save sends every saved field, and only those.
    expect(Object.keys(first?.request.changes ?? {}).sort()).toEqual([...SAVED_FIELDS].sort())
    // The session takes the id only once the server holds the draft.
    expect(session.getSnapshot().draftId).toBeNull()

    await first?.answer(applied(first.request))

    expect(session.getSnapshot()).toMatchObject({
      draftId: '01JFNEW0000000000000000001',
      revision: 1,
      save: { phase: 'saved', unsaved: false },
    })
    expect(store.get('01JFNEW0000000000000000001')).toBe(session)
    expect(store.get(null)).toBe(session)
    expect(onCreated).toHaveBeenCalledExactlyOnceWith(session, '01JFNEW0000000000000000001')
    expect(session.hasUnsavedChanges).toBe(false)

    session.updateDraft({ title: 'Second' })
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(calls[1]?.request).toMatchObject({
      id: '01JFNEW0000000000000000001',
      baseRevision: 1,
      changes: { title: 'Second' },
    })
    await calls[1]?.answer(applied(calls[1].request))
    expect(onCreated).toHaveBeenCalledOnce()
  })

  test('a stored cover and gallery: uploads not ready leave them as stored, so neither is sent', async () => {
    const { store, calls, applied } = savingStore()
    const session = store.open(
      ID,
      copy(
        {
          title: 'Stored',
          body: bodyOf('Stored words'),
          cover: { assetId: '01JFCOVER00000000000000000' },
          media: [{ assetId: '01JFMEDIA00000000000000000' }],
        },
        4,
        {
          stored: {
            coverAssetId: '01JFCOVER00000000000000000',
            media: ['01JFMEDIA00000000000000000'],
          },
        },
      ),
    )

    session.updateDraft({
      title: 'Changed',
      cover: { uploadId: 'up-new-cover', replaces: '01JFCOVER00000000000000000' },
      media: [{ assetId: '01JFMEDIA00000000000000000' }, { uploadId: 'up-new' }],
    })
    session.setContent(bodyOf('New words'))
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)

    const request = calls[0]?.request
    expect(request).toMatchObject({ id: ID, baseRevision: 4 })
    expect(Object.keys(request?.changes ?? {}).sort()).toEqual(['body', 'title'])
    expect(request?.changes).not.toHaveProperty('coverAssetId')
    expect(request?.changes).not.toHaveProperty('media')
    await calls[0]?.answer(applied(calls[0].request))
    expect(session.getSnapshot().stored).toEqual({
      coverAssetId: '01JFCOVER00000000000000000',
      media: ['01JFMEDIA00000000000000000'],
    })
  })

  test('the same pictures in another order are a change, and so is one replaced by another', async () => {
    const { store, calls, applied } = savingStore()
    const A = '01JFMEDIAA0000000000000000'
    const B = '01JFMEDIAB0000000000000000'
    const C = '01JFMEDIAC0000000000000000'
    const session = store.open(
      ID,
      copy({ media: [{ assetId: A }, { assetId: B }] }, 4, {
        stored: { coverAssetId: null, media: [A, B] },
      }),
    )

    session.updateDraft({ media: [{ assetId: B }, { assetId: A }] })
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(calls[0]?.request.changes).toEqual({ media: [B, A] })
    await calls[0]?.answer(applied(calls[0].request))

    session.updateDraft({ media: [{ assetId: C }, { assetId: A }] })
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(calls[1]?.request.changes).toEqual({ media: [C, A] })
  })

  test('a stored draft is the base of its first save: only what changed from the copy is sent', async () => {
    const { store, calls } = savingStore()
    const session = store.open(
      ID,
      copy(
        {
          type: 'post',
          title: 'Stored',
          subtitle: 'Kept',
          body: bodyOf('Stored words'),
          spaceId: '01JFSPACE00000000000000000',
          tags: ['kept'],
          visibility: 'space',
          rewardsEnabled: false,
        },
        4,
      ),
    )

    session.updateDraft({ title: 'Changed' })
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)

    expect(calls[0]?.request.changes).toEqual({ title: 'Changed' })
  })

  test('the session mirrors its queue status, and the queue is the one source of it', async () => {
    const { store, calls } = savingStore()
    const session = store.open(ID, copy({ title: 'Stored' }, 2))
    expect(session.getSnapshot().save).toBeNull()

    session.updateDraft({ title: 'Changed' })
    expect(session.getSnapshot().save).toBe(session.saveQueue?.getStatus())
    expect(session.getSnapshot().save?.phase).toBe('waiting')

    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(session.getSnapshot().save?.phase).toBe('saving')
    await calls[0]?.answer({ kind: 'refused', reason: 'draft-not-found' })
    expect(session.getSnapshot().save).toMatchObject({
      phase: 'stopped',
      reason: 'draft-not-found',
    })
  })

  test('a newer copy loaded into an idle session drops its queue; the next is based on the copy', async () => {
    const { store, calls, applied } = savingStore()
    const session = store.open(ID, copy({ title: 'One' }, 1))
    session.updateDraft({ title: 'Two' })
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    await calls[0]?.answer(applied(calls[0].request))
    session.mountScope()()

    store.open(ID, copy({ title: 'Three' }, 5))
    expect(session.saveQueue).toBeNull()

    session.updateDraft({ title: 'Four' })
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(calls[1]?.request).toMatchObject({ baseRevision: 5, changes: { title: 'Four' } })
  })
})

describe('a draft the page cannot open (isDraftOpenable false): nothing of autosave touches it', () => {
  function inertSession() {
    const fake = savingStore()
    const session = fake.store.open(ID, copy({ title: 'Stored' }, 3, { bodyIssue: 'unreadable' }))
    session.updateDraft({ title: 'Edited' })
    return { ...fake, session }
  }

  test('the one decision: isDraftOpenable reads the body issue', () => {
    expect(isDraftOpenable({ bodyIssue: null })).toBe(true)
    expect(isDraftOpenable({ bodyIssue: 'unreadable' })).toBe(false)
  })

  test('autosave: an edit makes no queue, no save status, and sends nothing', async () => {
    const { session, calls } = inertSession()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(session.saveQueue).toBeNull()
    expect(session.getSnapshot().save).toBeNull()
    expect(session.hasUnsavedChanges).toBe(false)
    expect(calls).toHaveLength(0)
  })

  test('the Save draft button (flushAll) sends nothing', async () => {
    const { store, calls } = inertSession()
    await expect(store.flushAll()).resolves.toEqual({ ok: true })
    await settleTimers()
    expect(calls).toHaveLength(0)
  })

  test('leaving: no warning either way, and the flush on leave sends nothing', async () => {
    const { store, calls } = inertSession()
    expect(store.leaveRisk('navigate')).toBe(false)
    expect(store.leaveRisk('close')).toBe(false)

    store.disableSaving(60_000)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(calls).toHaveLength(0)
  })

  test('ensureStored rejects: the draft is never saved from this page', async () => {
    const { session, calls } = inertSession()
    await expect(session.ensureStored()).rejects.toMatchObject({
      name: 'DraftNotStoredError',
      reason: 'not-openable',
    })
    expect(calls).toHaveLength(0)
  })
})

describe('leaving', () => {
  const words = (bytes: number) => bodyOf('x'.repeat(bytes))

  test('offline before the queue has tried to send: leaving the create routes asks too', () => {
    const { store } = savingStore({ online: false })
    store.open(ID, copy({}, 1)).setContent(bodyOf('Typed offline'))
    expect(store.get(ID)?.getSnapshot().save?.phase).toBe('waiting')
    expect(store.leaveRisk('navigate')).toBe(true)
  })

  test('two drafts each under the keepalive budget, together over it: closing is a risk', () => {
    const { store } = savingStore({ keepaliveMaxBytes: 65_536 })
    store.open(ID, copy({}, 1)).setContent(words(40_000))
    expect(store.leaveRisk('close')).toBe(false)

    store.open(OTHER, copy({}, 1)).setContent(words(40_000))
    expect(store.leaveRisk('close')).toBe(true)
    // The page stays when the author navigates: everything is sent after the leave.
    expect(store.leaveRisk('navigate')).toBe(false)
  })

  test('one draft over the budget, or a change behind a request: closing asks, navigating does not', async () => {
    const { store } = savingStore({ keepaliveMaxBytes: 65_536 })
    const big = store.open(ID, copy({}, 1))
    big.setContent(words(70_000))
    expect(store.leaveRisk('close')).toBe(true)
    expect(store.leaveRisk('navigate')).toBe(false)

    const small = savingStore()
    const session = small.store.open(OTHER, copy({}, 1))
    session.updateDraft({ title: 'One' })
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    session.updateDraft({ title: 'Two' })
    expect(small.store.leaveRisk('close')).toBe(true)
    expect(small.store.leaveRisk('navigate')).toBe(false)
  })

  test('a failed save is a risk both ways; a request in flight alone is not', async () => {
    const { store, calls } = savingStore()
    const session = store.open(ID, copy({}, 1))
    session.updateDraft({ title: 'Changed' })
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(store.leaveRisk('navigate')).toBe(false)
    expect(store.leaveRisk('close')).toBe(false)

    await calls[0]?.answer({ kind: 'retry' })
    expect(store.leaveRisk('navigate')).toBe(true)
    expect(store.leaveRisk('close')).toBe(true)
  })

  test('flushAll sends every draft at once and answers when all are saved', async () => {
    const { store, calls, applied } = savingStore()
    store.open(ID, copy({}, 1)).updateDraft({ title: 'One' })
    store.open(OTHER, copy({}, 1)).updateDraft({ title: 'Two' })

    const flushed = store.flushAll()
    await settleTimers()
    expect(calls.map((call) => call.request.id).sort()).toEqual([ID, OTHER])

    await calls[0]?.answer(applied(calls[0].request))
    await calls[1]?.answer(applied(calls[1].request))
    await expect(flushed).resolves.toEqual({ ok: true })
  })

  test('after the layout unmounts, an unsaved draft is sent at once and retried for the window only', async () => {
    const { store, calls } = savingStore()
    const session = store.open(ID, copy({}, 1))
    session.updateDraft({ title: 'Unsaved' })

    store.disableSaving(60_000)
    await settleTimers()
    expect(calls).toHaveLength(1)

    await calls[0]?.answer({ kind: 'retry' })
    await vi.advanceTimersByTimeAsync(RETRY_MAX_MS)
    expect(calls.length).toBeGreaterThan(1)

    await vi.advanceTimersByTimeAsync(60_000)
    for (const call of calls) await call.answer({ kind: 'retry' })
    const sent = calls.length
    await vi.advanceTimersByTimeAsync(10 * RETRY_MAX_MS)
    expect(calls).toHaveLength(sent)
    expect(session.saveQueue).toBeNull()
  })

  test('after the layout unmounts, a settled draft drops its queue at once', async () => {
    const { store, calls, applied } = savingStore()
    const session = store.open(ID, copy({}, 1))
    session.updateDraft({ title: 'Saved' })
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    await calls[0]?.answer(applied(calls[0].request))

    store.disableSaving(60_000)
    expect(session.saveQueue).toBeNull()
  })
})

describe('a new draft after a saved one', () => {
  test('startNewDraft: the saved draft stays under its id with its queue; /create opens an empty one', async () => {
    const { store, calls, applied } = savingStore()
    const listener = vi.fn()
    store.subscribeNewDraft(listener)
    const saved = store.open(null)
    saved.updateDraft({ title: 'Saved' })
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    await calls[0]?.answer(applied(calls[0].request))
    saved.updateDraft({ title: 'Saved, then changed' })

    store.startNewDraft()

    expect(listener).toHaveBeenCalledOnce()
    expect(store.getNewDraftGeneration()).toBe(1)
    const fresh = store.open(null)
    expect(fresh).not.toBe(saved)
    expect(fresh.getSnapshot()).toMatchObject({ draftId: null, revision: 0, draft: initialDraft })
    expect(store.get('01JFNEW0000000000000000001')).toBe(saved)

    // The saved draft's change is still sent, by its own queue.
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(calls[1]?.request).toMatchObject({
      id: '01JFNEW0000000000000000001',
      changes: { title: 'Saved, then changed' },
    })
  })
})

describe('ensureStored: the draft must be stored before an image is uploaded for it', () => {
  test('a stored draft: resolves at once with its id and revision, and sends nothing', async () => {
    const { store, calls } = savingStore()
    const session = store.open(ID, copy({ title: 'Stored' }, 4))
    await expect(session.ensureStored()).resolves.toEqual({ id: ID, revision: 4 })
    expect(calls).toHaveLength(0)
  })

  test('a new, empty draft: the first save goes now, without the delay, and calls share it', async () => {
    const { store, calls, applied } = savingStore()
    const session = store.open(null)

    const first = session.ensureStored()
    const second = session.ensureStored()
    await settleTimers()

    // One wait, one save.
    expect(second).toBe(first)
    expect(calls).toHaveLength(1)
    const [call] = calls
    if (!call) throw new Error('expected a call')
    expect(call.request).toMatchObject({ baseRevision: 0, changes: { title: '', body: [] } })
    // A first save carries no cover and an empty gallery: the server refuses one that names an image.
    expect(call.request.changes).toMatchObject({ coverAssetId: null, media: [] })
    expect(session.getSnapshot().draftId).toBeNull()

    await call.answer(applied(call.request))
    const stored = { id: call.request.id, revision: 1 }
    await expect(first).resolves.toEqual(stored)
    await expect(second).resolves.toEqual(stored)
    expect(session.getSnapshot().draftId).toBe(call.request.id)
  })

  test('waits through a failed request and through offline, readable meanwhile', async () => {
    const { store, calls, applied, online, goOnline } = savingStore()
    const session = store.open(null)
    let settled = false
    const stored = session.ensureStored().then((value) => {
      settled = true
      return value
    })
    await settleTimers()

    online.value = false
    await calls[0]?.answer({ kind: 'retry' })
    expect(session.getSnapshot().save?.phase).toBe('failed')
    await vi.advanceTimersByTimeAsync(RETRY_MAX_MS)
    expect(session.getSnapshot().save?.phase).toBe('offline')
    expect(settled).toBe(false)

    await goOnline()
    expect(calls).toHaveLength(2)
    expect(calls[1]?.request).toEqual(calls[0]?.request)
    const last = calls[1]
    if (!last) throw new Error('expected a retry')
    await last.answer(applied(last.request))
    await expect(stored).resolves.toEqual({ id: last.request.id, revision: 1 })
  })

  test('rejects with the stop reason; a call after the stop asks again', async () => {
    const { store, calls, applied } = savingStore()
    const session = store.open(null)
    const stopped = session.ensureStored()
    await settleTimers()
    await calls[0]?.answer({ kind: 'refused', reason: 'draft-limit-reached' })

    await expect(stopped).rejects.toMatchObject({
      name: 'DraftNotStoredError',
      reason: 'draft-limit-reached',
    })
    expect(session.getSnapshot().save).toMatchObject({
      phase: 'stopped',
      reason: 'draft-limit-reached',
    })

    const again = session.ensureStored()
    await settleTimers()
    expect(calls).toHaveLength(2)
    const retry = calls[1]
    if (!retry) throw new Error('expected a second request')
    await retry.answer(applied(retry.request))
    await expect(again).resolves.toMatchObject({ revision: 1 })
  })

  test('a stop retrying cannot lift: rejects again, and sends nothing more', async () => {
    const { store, calls } = savingStore()
    const session = store.open(null)
    const first = session.ensureStored()
    await settleTimers()
    await calls[0]?.answer({ kind: 'refused', reason: 'bad-input' })
    await expect(first).rejects.toMatchObject({ reason: 'bad-input' })

    await expect(session.ensureStored()).rejects.toMatchObject({ reason: 'bad-input' })
    expect(calls).toHaveLength(1)
  })

  test('the signal aborts one caller with an AbortError; the save goes on for the others', async () => {
    const { store, calls, applied } = savingStore()
    const session = store.open(null)
    const controller = new AbortController()
    const aborted = session.ensureStored({ signal: controller.signal })
    const kept = session.ensureStored()
    await settleTimers()

    controller.abort()
    await expect(aborted).rejects.toMatchObject({ name: 'AbortError' })

    const call = calls[0]
    if (!call) throw new Error('expected a call')
    await call.answer(applied(call.request))
    await expect(kept).resolves.toMatchObject({ revision: 1 })
  })

  test('an aborted signal rejects at once and sends nothing', async () => {
    const { store, calls } = savingStore()
    const session = store.open(null)
    await expect(session.ensureStored({ signal: AbortSignal.abort() })).rejects.toMatchObject({
      name: 'AbortError',
    })
    await settleTimers()
    expect(calls).toHaveLength(0)
  })

  test('dropping the queue (disposeQueue) rejects the wait with an AbortError', async () => {
    const { store } = savingStore({ online: false })
    const session = store.open(null)
    const waiting = session.ensureStored()
    await settleTimers()
    session.disposeQueue()
    await expect(waiting).rejects.toMatchObject({ name: 'AbortError' })
  })

  test('with saving not enabled, it rejects: nothing would store the draft', async () => {
    const session = new DraftStore().open(null)
    await expect(session.ensureStored()).rejects.toMatchObject({ reason: 'saving-off' })
  })
})

describe('coming back to a draft within the 60 s after leaving (one tab)', () => {
  test('offline: the new store takes the old session over; one save, both edits, no conflict', async () => {
    const fake = createFakeSaving({ online: false })
    const handover: DraftHandover = new Map()
    const first = new DraftStore({ handover })
    first.enableSaving(fake.saving)
    const before = first.open(ID, copy({ title: 'Stored' }, 3))
    before.setContent(bodyOf('Typed offline'))

    // The author leaves the create routes: the layout goes, its store keeps retrying for 60 s.
    first.disableSaving(60_000)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(fake.calls).toHaveLength(0)

    // Back to the same draft: a new store, and the server's copy, still at revision 3.
    const second = new DraftStore({ handover })
    second.enableSaving(fake.saving)
    const after = second.open(ID, copy({ title: 'Stored' }, 3))
    expect(after).toBe(before)
    // A scope of the new store commits it (`DraftScope`'s effect): it is the new store's now.
    second.claim(after)
    expect(after.draftRef.current.body).toBe(bodyOf('Typed offline'))
    after.setContent(bodyOf('Typed offline, then more'))

    // Past the old store's deadline: the taken-over queue is not dropped.
    await vi.advanceTimersByTimeAsync(60_000)
    await fake.goOnline()

    expect(fake.calls).toHaveLength(1)
    const [call] = fake.calls
    if (!call) throw new Error('expected a save')
    expect(call.request).toMatchObject({ id: ID, baseRevision: 3 })
    expect(call.request.changes.body).toEqual(JSON.parse(bodyOf('Typed offline, then more')))
    await call.answer(fake.applied(call.request))
    await vi.advanceTimersByTimeAsync(60_000)

    expect(fake.calls).toHaveLength(1)
    expect(after.getSnapshot()).toMatchObject({ revision: 4, save: { phase: 'saved' } })
  })

  test('a save of the old queue in flight: the new edits go after it, on its revision', async () => {
    const fake = createFakeSaving()
    const handover: DraftHandover = new Map()
    const first = new DraftStore({ handover })
    first.enableSaving(fake.saving)
    first.open(ID, copy({ title: 'Stored' }, 3)).setContent(bodyOf('One'))
    first.disableSaving(60_000)
    await settleTimers()
    expect(fake.calls).toHaveLength(1)

    const second = new DraftStore({ handover })
    second.enableSaving(fake.saving)
    const session = second.open(ID, copy({ title: 'Stored' }, 3))
    session.setContent(bodyOf('One, two'))

    const [old] = fake.calls
    if (!old) throw new Error('expected the old save')
    await old.answer(fake.applied(old.request))
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)

    expect(fake.calls).toHaveLength(2)
    const next = fake.calls[1]
    if (!next) throw new Error('expected the new save')
    expect(next.request).toMatchObject({ id: ID, baseRevision: 4 })
    await next.answer(fake.applied(next.request))
    expect(session.getSnapshot()).toMatchObject({ revision: 5, save: { phase: 'saved' } })
  })

  test('the old queue saves within the window: the session is no longer handed over', async () => {
    const fake = createFakeSaving()
    const handover: DraftHandover = new Map()
    const first = new DraftStore({ handover })
    first.enableSaving(fake.saving)
    const before = first.open(ID, copy({ title: 'Stored' }, 3))
    before.setContent(bodyOf('Saved on the way out'))
    first.disableSaving(60_000)
    await settleTimers()
    expect(handover.has(ID)).toBe(true)

    const [call] = fake.calls
    if (!call) throw new Error('expected the flush')
    await call.answer(fake.applied(call.request))

    expect(handover.size).toBe(0)
    const after = new DraftStore({ handover }).open(ID, copy({ title: 'Stored' }, 4))
    expect(after).not.toBe(before)
  })

  test('a settled session is not handed over: the new store opens the copy fresh', () => {
    const fake = createFakeSaving()
    const handover: DraftHandover = new Map()
    const first = new DraftStore({ handover })
    first.enableSaving(fake.saving)
    const before = first.open(ID, copy({ title: 'Stored' }, 3))
    first.disableSaving(60_000)
    const after = new DraftStore({ handover }).open(ID, copy({ title: 'Stored' }, 3))
    expect(after).not.toBe(before)
    expect(handover.size).toBe(0)
  })
})

describe('how the flush on closing the tab ends, and what the next visit of the tab does', () => {
  // The pagehide flush is `flushAll()`; the transport sends it with keepalive (its own tests pin
  // that, and the fallback over the budget). The next visit reads the tab's record through
  // `decideCopy`, the record outliving the page in sessionStorage.
  async function closeAfterAnEdit(options: Parameters<typeof savingStore>[0] = {}, text = 'Edit') {
    const fake = savingStore(options)
    // The page loaded the draft at revision 3: `DraftRouteScope` makes that what the tab knows.
    fake.record.reset(ID, 3)
    const session = fake.store.open(ID, copy({ title: 'Stored' }, 3))
    session.setContent(bodyOf(text))
    const risk = fake.store.leaveRisk('close')
    void fake.store.flushAll()
    await settleTimers()
    return { ...fake, session, risk }
  }

  test('sent and answered: the record holds the revision; the next copy loads at once', async () => {
    const { risk, calls, applied, record } = await closeAfterAnEdit()
    expect(risk).toBe(false)
    const [call] = calls
    if (!call) throw new Error('expected the flush')
    await call.answer(applied(call.request))

    expect(record.get(ID)).toEqual({ revision: 4, unsettled: false })
    expect(decideCopy(record.get(ID), 4, 0)).toEqual({ kind: 'load' })
  })

  test('sent, the page gone before the answer: the next visit waits for a copy that holds it', async () => {
    const { risk, calls, record } = await closeAfterAnEdit()
    expect(risk).toBe(false)
    expect(calls).toHaveLength(1)

    // Nothing answers: the record stays unsettled at the revision the save was based on.
    expect(record.get(ID)).toEqual({ revision: 3, unsettled: true })
    // A copy read before the keepalive save landed is read again; a newer one loads.
    expect(decideCopy(record.get(ID), 3, 0)).toMatchObject({ kind: 'read-again' })
    expect(decideCopy(record.get(ID), 4, 1)).toEqual({ kind: 'load-and-reset' })
    // If the save never landed (the server failed it), the reads end and the stored copy loads.
    expect(decideCopy(record.get(ID), 3, 3, true)).toEqual({ kind: 'load-and-reset' })
  })

  test('the page never recorded the load: the unanswered save still makes the next visit wait', async () => {
    const fake = savingStore()
    const session = fake.store.open(ID, copy({ title: 'Stored' }, 3))
    session.setContent(bodyOf('Edit'))
    void fake.store.flushAll()
    await settleTimers()

    // Without the base, a copy at 3 would load over the save in flight, and the next save, built
    // on 3 after the old one landed at 4, would be the author's own conflict.
    expect(fake.record.get(ID)).toEqual({ revision: 3, unsettled: true })
    expect(decideCopy(fake.record.get(ID), 3, 0)).toMatchObject({ kind: 'read-again' })
  })

  test('too large for keepalive: closing asks first; gone anyway, it ends as an unanswered save', async () => {
    const { risk, calls, record } = await closeAfterAnEdit(
      { keepaliveMaxBytes: 65_536 },
      'x'.repeat(70_000),
    )
    expect(risk).toBe(true)
    // The transport sends it without keepalive; the page going cancels it. The record cannot tell
    // that from a request that landed, so the next visit reads again, then loads what is stored.
    expect(calls).toHaveLength(1)
    expect(record.get(ID)).toEqual({ revision: 3, unsettled: true })
    expect(decideCopy(record.get(ID), 3, 3, true)).toEqual({ kind: 'load-and-reset' })
  })

  test('offline: closing asks first; gone anyway, nothing was sent and the next copy loads at once', async () => {
    const { risk, calls, record } = await closeAfterAnEdit({ online: false })
    // Before the queue has tried to send (its phase still waiting): offline is known now.
    expect(risk).toBe(true)
    expect(calls).toHaveLength(0)
    expect(record.get(ID)).toEqual({ revision: 3, unsettled: false })
    expect(decideCopy(record.get(ID), 3, 0)).toEqual({ kind: 'load' })
  })
})

describe('ensureStored after a stop known at once', () => {
  test('saving-off, then saving enabled: the next call asks again', async () => {
    const fake = createFakeSaving()
    const store = new DraftStore()
    const session = store.open(null)
    await expect(session.ensureStored()).rejects.toMatchObject({ reason: 'saving-off' })

    store.enableSaving(fake.saving)
    const again = session.ensureStored()
    await settleTimers()
    expect(fake.calls).toHaveLength(1)
    const [call] = fake.calls
    if (!call) throw new Error('expected the first save')
    await call.answer(fake.applied(call.request))
    await expect(again).resolves.toMatchObject({ revision: 1 })
  })

  test('a body too large stops at once; after shortening, the next call sends now', async () => {
    const { store, calls, applied } = savingStore()
    const session = store.open(null)
    session.setContent(bodyOf('x'.repeat(1_000_001)))
    await expect(session.ensureStored()).rejects.toMatchObject({ reason: 'draft-too-large' })

    session.setContent(bodyOf('short now'))
    const again = session.ensureStored()
    await settleTimers()
    // Now, without the delay.
    expect(calls).toHaveLength(1)
    const [call] = calls
    if (!call) throw new Error('expected the first save')
    await call.answer(applied(call.request))
    await expect(again).resolves.toMatchObject({ revision: 1 })
  })
})

describe('what a session takes as saved', () => {
  test('a change not sent yet never becomes the base of a later queue', async () => {
    const { store, calls } = savingStore()
    const session = store.open(ID, copy({ title: 'Stored' }, 3))
    session.updateDraft({ title: 'Edited, not sent' })
    expect(session.getSnapshot().save?.unsaved).toBe(true)

    // The queue goes (as after the window following a leave); the next change makes a new one.
    session.disposeQueue()
    session.updateDraft({ subtitle: 'Then this' })
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)

    expect(calls).toHaveLength(1)
    expect(calls[0]?.request).toMatchObject({
      baseRevision: 3,
      changes: { title: 'Edited, not sent', subtitle: 'Then this' },
    })
  })
})

describe('leaving, then a stop within the window', () => {
  test('a queue that stops while it retries leaves the handover at once', async () => {
    const fake = createFakeSaving()
    const handover: DraftHandover = new Map()
    const first = new DraftStore({ handover })
    first.enableSaving(fake.saving)
    const session = first.open(ID, copy({ title: 'Stored' }, 3))
    session.updateDraft({ title: 'Edited' })
    first.disableSaving(60_000)
    await settleTimers()
    expect(handover.has(ID)).toBe(true)

    await fake.calls[0]?.answer({ kind: 'refused', reason: 'draft-not-found' })
    expect(handover.size).toBe(0)
    expect(session.saveQueue).toBeNull()
  })
})

describe('the saved signal (subscribeSaved)', () => {
  test('every confirmed save of any session, synchronously, created on a first save', async () => {
    const { store, calls, applied } = savingStore()
    const events: unknown[] = []
    const revisionsSeen: number[] = []
    const fresh = store.open(null)
    store.subscribeSaved((event) => {
      events.push(event)
      revisionsSeen.push(fresh.getSnapshot().revision)
    })

    fresh.updateDraft({ title: 'New one', type: 'post' })
    store.open(ID, copy({ title: 'Stored' }, 3)).updateDraft({ title: 'Renamed' })
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(calls).toHaveLength(2)
    for (const call of [...calls]) await call.answer(applied(call.request))

    expect(events).toEqual([
      {
        id: calls[0]?.request.id,
        revision: 1,
        created: true,
        title: 'New one',
        type: 'post',
        savedAt: SAVED_AT,
      },
      { id: ID, revision: 4, created: false, title: 'Renamed', type: 'article', savedAt: SAVED_AT },
    ])
    // Told as the answer is taken in: the session already holds the revision.
    expect(revisionsSeen[0]).toBe(1)
  })

  test('unsubscribing stops it', async () => {
    const { store, calls, applied } = savingStore()
    const listener = vi.fn()
    const unsubscribe = store.subscribeSaved(listener)
    unsubscribe()
    store.open(ID, copy({}, 1)).updateDraft({ title: 'A' })
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    const [call] = calls
    if (call) await call.answer(applied(call.request))
    expect(listener).not.toHaveBeenCalled()
  })
})

describe('pauseSaving: stop a draft, then go on or drop it', () => {
  test('nothing held: resolves at once', async () => {
    const { store } = savingStore()
    let paused = false
    void store.pauseSaving(ID).then(() => {
      paused = true
    })
    await Promise.resolve()
    await Promise.resolve()
    expect(paused).toBe(true)
  })

  test('waits for the request in flight; a retry after it is not sent; edits stay unsaved', async () => {
    const { store, calls, applied } = savingStore()
    const session = store.open(ID, copy({ title: 'Stored' }, 3))
    session.updateDraft({ title: 'Edited' })
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(calls).toHaveLength(1)

    let handle: Awaited<ReturnType<typeof store.pauseSaving>> | undefined
    void store.pauseSaving(ID).then((paused) => {
      handle = paused
    })
    await settleTimers()
    expect(handle).toBeUndefined()

    await calls[0]?.answer({ kind: 'retry' })
    expect(handle).toBeDefined()
    session.updateDraft({ subtitle: 'While paused' })
    await vi.advanceTimersByTimeAsync(RETRY_MAX_MS * 4)
    expect(calls).toHaveLength(1)
    expect(handle?.hasUnsavedChanges()).toBe(true)
    expect(store.hasUnsavedWork()).toBe(true)

    handle?.resume()
    await settleTimers()
    expect(calls).toHaveLength(2)
    const retry = calls[1]
    if (!retry) throw new Error('expected the retry')
    await retry.answer(applied(retry.request))
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(calls[2]?.request.changes).toMatchObject({ subtitle: 'While paused' })
  })

  test('a request never answered: resolves within REQUEST_TIMEOUT_MS, and never rejects', async () => {
    const { store, calls } = savingStore()
    store.open(ID, copy({}, 3)).updateDraft({ title: 'Edited' })
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(calls).toHaveLength(1)
    let paused = false
    void store.pauseSaving(ID).then(() => {
      paused = true
    })
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS)
    expect(paused).toBe(true)
  })

  test('pauses the new draft that took the id, and a session handed over from a left layout', async () => {
    const fake = createFakeSaving()
    const handover: DraftHandover = new Map()
    const first = new DraftStore({ handover })
    first.enableSaving(fake.saving)
    const fresh = first.open(null)
    fresh.updateDraft({ title: 'First' })
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    const [created] = fake.calls
    if (!created) throw new Error('expected the first save')
    await created.answer(fake.applied(created.request))
    const id = created.request.id
    fresh.updateDraft({ title: 'Second' })
    first.disableSaving(60_000)
    await settleTimers()
    expect(fake.calls).toHaveLength(2)
    await fake.calls[1]?.answer({ kind: 'retry' })

    const second = new DraftStore({ handover })
    second.enableSaving(fake.saving)
    const paused = await second.pauseSaving(id)
    await vi.advanceTimersByTimeAsync(RETRY_MAX_MS * 4)
    expect(fake.calls).toHaveLength(2)

    paused.drop()
    expect(handover.size).toBe(0)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(fake.calls).toHaveLength(2)
  })

  test('drop: the sessions leave the store, waits reject, the record keeps the id, listeners hear it', async () => {
    const { store, calls, applied, record, online } = savingStore()
    const fresh = store.open(null)
    fresh.updateDraft({ title: 'To delete' })
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    const [call] = calls
    if (!call) throw new Error('expected the first save')
    await call.answer(applied(call.request))
    const id = call.request.id

    online.value = false
    fresh.updateDraft({ title: 'Unsaved, then deleted' })
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(store.hasUnsavedWork()).toBe(true)
    expect(store.leaveRisk('navigate')).toBe(true)

    const dropped = vi.fn()
    store.onDrop(dropped)
    const paused = await store.pauseSaving(id)
    paused.drop()

    expect(store.get(id)).toBeUndefined()
    expect(store.get(null)).toBeUndefined()
    expect(store.hasUnsavedWork()).toBe(false)
    expect(store.leaveRisk('navigate')).toBe(false)
    expect(store.leaveRisk('close')).toBe(false)
    expect(record.get(id)).toEqual({ revision: 1, unsettled: false })
    expect(dropped).toHaveBeenCalledExactlyOnceWith(id)
  })

  test('drop rejects a waiting ensureStored with an AbortError, for a new draft by its minted id', async () => {
    const { store, online, calls } = savingStore()
    online.value = false
    const fresh = store.open(null)
    const waiting = fresh.ensureStored()
    await settleTimers()
    const id = fresh.saveQueue?.id
    if (!id) throw new Error('expected the minted id')

    const paused = await store.pauseSaving(id)
    paused.drop()
    await expect(waiting).rejects.toMatchObject({ name: 'AbortError' })
    expect(store.get(null)).toBeUndefined()
    expect(calls).toHaveLength(0)
  })
})

describe('session.flush for publish', () => {
  test('everything saved: the id and the revision the server holds; a stop: its reason', async () => {
    const { store, calls, applied } = savingStore()
    const session = store.open(ID, copy({ title: 'Stored' }, 3))
    await expect(session.flush()).resolves.toEqual({ ok: true, id: ID, revision: 3 })

    session.updateDraft({ title: 'Edited' })
    const flushed = session.flush()
    await settleTimers()
    const [call] = calls
    if (!call) throw new Error('expected the flush')
    await call.answer(applied(call.request))
    await expect(flushed).resolves.toEqual({ ok: true, id: ID, revision: 4 })

    session.updateDraft({ title: 'Edited again' })
    const stopped = session.flush()
    await settleTimers()
    await calls[1]?.answer({ kind: 'refused', reason: 'draft-published' })
    await expect(stopped).resolves.toEqual({
      ok: false,
      reason: 'stopped',
      stop: 'draft-published',
    })
  })

  test('a new draft with nothing in it: ok, with no id and revision 0', async () => {
    const { store } = savingStore()
    await expect(store.open(null).flush()).resolves.toEqual({ ok: true, id: null, revision: 0 })
  })

  test('a change between the flush and the pause is kept, and the caller sees it unsaved', async () => {
    const { store, calls, applied } = savingStore()
    const session = store.open(ID, copy({ title: 'Stored' }, 3))
    session.updateDraft({ title: 'Ready' })
    const flushed = session.flush()
    await settleTimers()
    await calls[0]?.answer(applied(calls[0].request))
    await expect(flushed).resolves.toMatchObject({ ok: true, revision: 4 })

    // The author types between publish's flush and its pause.
    session.updateDraft({ title: 'Ready, and one more word' })
    const paused = await store.pauseSaving(ID)
    expect(paused.hasUnsavedChanges()).toBe(true)
    await expect(session.flush()).resolves.toEqual({ ok: false, reason: 'paused' })
    expect(calls).toHaveLength(1)

    // Publish goes round again: resume, flush, pause.
    paused.resume()
    const again = session.flush()
    await settleTimers()
    const second = calls[1]
    if (!second) throw new Error('expected the second flush')
    expect(second.request.changes).toMatchObject({ title: 'Ready, and one more word' })
    await second.answer(applied(second.request))
    await expect(again).resolves.toEqual({ ok: true, id: ID, revision: 5 })
    expect((await store.pauseSaving(ID)).hasUnsavedChanges()).toBe(false)
  })
})

describe('a session taken over in a render that never commits', () => {
  test('is left to the old window, which disposes it: nothing keeps retrying unowned', async () => {
    const fake = createFakeSaving({ online: false })
    const handover: DraftHandover = new Map()
    const first = new DraftStore({ handover })
    first.enableSaving(fake.saving)
    const session = first.open(ID, copy({ title: 'Stored' }, 3))
    session.updateDraft({ title: 'Typed offline' })
    first.disableSaving(60_000)

    // A store renders the draft, and React drops that render: no scope commits, no `claim`.
    const dropped = new DraftStore({ handover })
    expect(dropped.open(ID, copy({ title: 'Stored' }, 3))).toBe(session)
    expect(handover.has(ID)).toBe(true)

    await vi.advanceTimersByTimeAsync(60_000)
    expect(session.saveQueue).toBeNull()
    expect(handover.size).toBe(0)
    await fake.goOnline()
    expect(fake.calls).toHaveLength(0)
  })
})

describe('the new draft left before its first save was answered', () => {
  test('is handed over under its minted id, so the address its entry records opens it', async () => {
    const fake = createFakeSaving({ online: false })
    const minted: string[] = []
    fake.saving.onMinted = (_session, id) => {
      minted.push(id)
    }
    const handover: DraftHandover = new Map()
    const first = new DraftStore({ handover })
    first.enableSaving(fake.saving)
    const fresh = first.open(null)
    fresh.updateDraft({ title: 'Written, then left' })
    expect(minted).toEqual([fresh.saveQueue?.id])
    first.disableSaving(60_000)
    const [id] = minted
    if (!id) throw new Error('expected the minted id')
    expect(handover.has(id)).toBe(true)

    // Back to the entry: the new layout asks for `/create/<id>`, which the server answers as a free
    // id (the save has not landed). Its scope opens the id: the author's draft, not an empty one.
    const second = new DraftStore({ handover })
    second.enableSaving(fake.saving)
    const back = second.open(id)
    expect(back).toBe(fresh)
    second.claim(back)
    expect(handover.size).toBe(0)
    expect(back.draftRef.current.title).toBe('Written, then left')

    await fake.goOnline()
    expect(fake.calls).toHaveLength(1)
    expect(fake.calls[0]?.request).toMatchObject({ id, baseRevision: 0 })
  })
})
