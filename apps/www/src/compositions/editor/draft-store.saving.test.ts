import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { bodyOf, createFakeSaving, settleTimers } from '../../../test/draft-saving'
import { RETRY_MAX_MS, SAVE_DELAY_MS } from './draft-save-queue'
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
  test('no queue until a saved field changes; the cover, the gallery and the mode make none', () => {
    const { store } = savingStore()
    const session = store.open(null)

    session.updateDraft({ coverUrl: 'blob:cover', media: ['blob:one'] })
    session.toggleMode()
    expect(session.saveQueue).toBeNull()

    session.updateDraft({ title: 'A title' })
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

  test('a stored draft with a cover and a gallery: a save never carries either', async () => {
    const { store, calls, applied } = savingStore()
    const session = store.open(
      ID,
      copy({ title: 'Stored', body: bodyOf('Stored words') }, 4, {
        stored: {
          coverAssetId: '01JFCOVER00000000000000000',
          media: ['01JFMEDIA00000000000000000'],
        },
      }),
    )

    session.updateDraft({ title: 'Changed', coverUrl: 'blob:new-cover', media: ['blob:new'] })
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
    // A first save never carries the cover or the gallery.
    expect(call.request.changes).not.toHaveProperty('coverAssetId')
    expect(call.request.changes).not.toHaveProperty('media')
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
    expect(decideCopy(record.get(ID), 3, 3)).toEqual({ kind: 'load-and-reset' })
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
    expect(decideCopy(record.get(ID), 3, 3)).toEqual({ kind: 'load-and-reset' })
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
