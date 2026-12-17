import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { bodyOf, createFakeSaving, settleTimers } from '../../../test/draft-saving'
import { RETRY_MAX_MS, SAVE_DELAY_MS } from './draft-save-queue'
import { type Draft, type DraftCopy, DraftStore, initialDraft } from './draft-store'
import { SAVED_FIELDS } from './saved-fields'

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

describe('a body the editor could not open is never saved', () => {
  function issueSession() {
    const fake = savingStore()
    const session = fake.store.open(ID, copy({ title: 'Stored' }, 3, { bodyIssue: 'unreadable' }))
    session.updateDraft({ title: 'Edited' })
    return { ...fake, session }
  }

  test('autosave: an edit makes no queue and sends nothing', async () => {
    const { session, calls } = issueSession()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(session.saveQueue).toBeNull()
    expect(calls).toHaveLength(0)
  })

  test('the Save draft button (flushAll) sends nothing and reports the issue', async () => {
    const { store, calls } = issueSession()
    await expect(store.flushAll()).resolves.toEqual({ ok: false, reason: 'body-issue' })
    await settleTimers()
    expect(calls).toHaveLength(0)
  })

  test('the flush on leave (disableSaving) sends nothing; leaving is a risk either way', async () => {
    const { store, calls } = issueSession()
    expect(store.leaveRisk('navigate')).toBe(true)
    expect(store.leaveRisk('close')).toBe(true)

    store.disableSaving(60_000)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(calls).toHaveLength(0)
  })
})

describe('leaving', () => {
  const words = (bytes: number) => bodyOf('x'.repeat(bytes))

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
