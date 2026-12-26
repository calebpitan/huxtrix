import { act, render } from '@testing-library/react'

import { IDBFactory, IDBKeyRange } from 'fake-indexeddb'
import { type MockInstance, afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { DraftScope } from '@/compositions/editor/DraftScope'
import { TextEditorProvider } from '@/compositions/editor/TextEditorProvider'
import { COPY_MAX_AGE_MS, createDraftCopies } from '@/compositions/editor/draft-copies'
import { COPY_WRITE_INTERVAL_MS } from '@/compositions/editor/draft-copy-writer'
import { SAVE_DELAY_MS } from '@/compositions/editor/draft-save-queue'
import { DraftStore } from '@/compositions/editor/draft-store'

import { copyWrite, rawCopies } from '../../../test/draft-copies'
import { bodyOf } from '../../../test/draft-saving'
import { createStoreProbe } from '../../../test/editor'
import { createTestTRPC } from '../../../test/trpc'
import { DraftAutosave, SAVE_AFTER_LEAVE_MS } from './DraftAutosave'
import { NEW_DRAFT_MARK_KEY } from './draft-address'

const { StoreProbe, heldStore } = createStoreProbe()

const ULID = /^[0-9A-HJKMNP-TV-Z]{26}$/

function renderAutosave({ page = true }: { page?: boolean } = {}) {
  const trpc = createTestTRPC()
  const view = render(
    <TextEditorProvider>
      <StoreProbe />
      <DraftAutosave />
      <DraftScope draftId={null} page={page}>
        <span />
      </DraftScope>
    </TextEditorProvider>,
    { wrapper: trpc.wrapper },
  )
  return { trpc, view }
}

let replaceState: MockInstance<History['replaceState']>

beforeEach(() => {
  vi.useFakeTimers()
  window.history.replaceState({ __NA: true, keep: 1 }, '', '/create')
  replaceState = vi.spyOn(window.history, 'replaceState')
})

afterEach(() => {
  replaceState.mockRestore()
  vi.useRealTimers()
})

test('the first save of the new draft goes as draft.save with an upper-case ULID, and re-addresses the page', async () => {
  const { trpc } = renderAutosave()
  act(() => {
    heldStore().get(null)?.setContent(bodyOf('First words'))
  })
  await act(() => vi.advanceTimersByTimeAsync(SAVE_DELAY_MS))

  const [save] = trpc.callsTo('draft.save')
  const input = save?.input as { id: string; baseRevision: number }
  expect(input.id).toMatch(ULID)
  expect(input.baseRevision).toBe(0)
  // The entry the draft is written on records its id at once, the address stays (Back to it).
  expect(replaceState).toHaveBeenCalledExactlyOnceWith(
    { keep: 1, [NEW_DRAFT_MARK_KEY]: input.id },
    '',
    '/create',
  )
  replaceState.mockClear()

  await act(async () => {
    save?.resolve({ status: 'applied', id: input.id, revision: 1 })
    await vi.advanceTimersByTimeAsync(0)
  })

  expect(replaceState).toHaveBeenCalledExactlyOnceWith(
    { keep: 1, [NEW_DRAFT_MARK_KEY]: input.id },
    '',
    `/create/${input.id}`,
  )
  expect(window.location.pathname).toBe(`/create/${input.id}`)
})

test('a new draft the page does not show leaves the address alone when first saved', async () => {
  // Only a slot shows the new draft: the page shows another one, or none.
  const { trpc } = renderAutosave({ page: false })
  act(() => {
    heldStore().get(null)?.updateDraft({ title: 'Not the page' })
  })
  await act(() => vi.advanceTimersByTimeAsync(SAVE_DELAY_MS))
  const [save] = trpc.callsTo('draft.save')
  const input = save?.input as { id: string }
  await act(async () => {
    save?.resolve({ status: 'applied', id: input.id, revision: 1 })
    await vi.advanceTimersByTimeAsync(0)
  })
  expect(heldStore().get(null)?.getSnapshot().draftId).toBe(input.id)
  expect(replaceState).not.toHaveBeenCalled()
})

test('the tab is hidden: what is unsaved is sent at once', async () => {
  const { trpc } = renderAutosave()
  act(() => {
    heldStore().get(null)?.updateDraft({ title: 'Before the tab goes' })
  })

  window.dispatchEvent(new Event('pagehide'))
  await act(() => vi.advanceTimersByTimeAsync(0))

  expect(trpc.callsTo('draft.save')).toHaveLength(1)
})

test('the layout unmounts: unsaved drafts are sent at once, retried for the window, then dropped', async () => {
  const { trpc, view } = renderAutosave()
  act(() => {
    heldStore().get(null)?.updateDraft({ title: 'Left behind' })
  })
  const session = heldStore().get(null)

  view.unmount()
  await vi.advanceTimersByTimeAsync(0)
  expect(trpc.callsTo('draft.save')).toHaveLength(1)

  // No answer, again and again: the queue keeps its backoff only for the window.
  for (let elapsed = 0; elapsed <= SAVE_AFTER_LEAVE_MS; elapsed += 1_000) {
    for (const call of trpc.callsTo('draft.save')) call.reject()
    await vi.advanceTimersByTimeAsync(1_000)
  }
  for (const call of trpc.callsTo('draft.save')) call.reject()
  await vi.advanceTimersByTimeAsync(0)
  const sent = trpc.callsTo('draft.save').length
  expect(sent).toBeGreaterThan(1)

  await vi.advanceTimersByTimeAsync(10 * SAVE_AFTER_LEAVE_MS)
  expect(trpc.callsTo('draft.save')).toHaveLength(sent)
  expect(session?.saveQueue).toBeNull()
})

describe('saved while Back had left the entry (the leave prompt open)', () => {
  /** The navigation guard's own listener: it stops every pop it holds or undoes, ahead of ours. */
  const stopPop = (event: Event) => {
    event.stopImmediatePropagation()
  }
  let navigation: EventTarget | undefined

  beforeEach(() => {
    window.addEventListener('popstate', stopPop)
  })

  afterEach(() => {
    window.removeEventListener('popstate', stopPop)
    if (navigation) {
      Reflect.deleteProperty(window, 'navigation')
      navigation = undefined
    }
  })

  /** A browser with the Navigation API: only what the layout listens to. */
  function withNavigationApi(): EventTarget {
    const target = new EventTarget()
    Object.defineProperty(window, 'navigation', { value: target, configurable: true })
    navigation = target
    return target
  }

  /** Types, sends, and has the first save answered while the location is another entry. */
  async function savedAwayFromTheEntry() {
    const rendered = renderAutosave()
    act(() => {
      heldStore().get(null)?.updateDraft({ title: 'Typed, then Back' })
    })
    const entry: unknown = window.history.state
    await act(() => vi.advanceTimersByTimeAsync(SAVE_DELAY_MS))
    const [save] = rendered.trpc.callsTo('draft.save')
    const input = save?.input as { id: string }

    // Back: the location is the previous entry while the prompt is open.
    window.history.replaceState({ other: true }, '', '/')
    window.dispatchEvent(new PopStateEvent('popstate', { state: { other: true } }))
    await act(async () => {
      save?.resolve({ status: 'applied', id: input.id, revision: 1 })
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(window.location.pathname).toBe('/')
    return { ...rendered, entry, id: input.id }
  }

  /** The guard puts the entry back (`history.go`), its pop stopped before ours. */
  function traverseTo(state: unknown, path: string, target?: EventTarget) {
    window.history.replaceState(state, '', path)
    window.dispatchEvent(new PopStateEvent('popstate', { state }))
    target?.dispatchEvent(new Event('currententrychange'))
  }

  test("with the Navigation API: addressed when the draft's entry is current again, never another", async () => {
    const target = withNavigationApi()
    const { entry, id } = await savedAwayFromTheEntry()

    // Another /create entry first (it records no draft): left alone.
    traverseTo(null, '/create', target)
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(window.location.pathname).toBe('/create')

    // The author stays: the guard restores the draft's entry.
    traverseTo(entry, '/create', target)
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(window.location.pathname).toBe(`/create/${id}`)
  })

  test("without it: addressed at the draft's next confirmed save", async () => {
    const { entry, id, trpc } = await savedAwayFromTheEntry()
    traverseTo(entry, '/create')
    await act(() => vi.advanceTimersByTimeAsync(0))
    // Nothing tells the page the entry is back.
    expect(window.location.pathname).toBe('/create')

    act(() => {
      heldStore().get(null)?.updateDraft({ title: 'Typed, then Back, then more' })
    })
    await act(() => vi.advanceTimersByTimeAsync(SAVE_DELAY_MS))
    const next = trpc.callsTo('draft.save')[1]
    const input = next?.input as { id: string }
    await act(async () => {
      next?.resolve({ status: 'applied', id: input.id, revision: 2 })
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(window.location.pathname).toBe(`/create/${id}`)
  })
})

test('a new draft takes its address at its first recovery copy, before its first save is answered (#73)', async () => {
  // IndexedDB (fake-indexeddb) runs on `setImmediate`, which stays real here.
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
  })
  vi.stubGlobal('indexedDB', new IDBFactory())
  vi.stubGlobal('IDBKeyRange', IDBKeyRange)
  const trpc = createTestTRPC()
  render(
    <TextEditorProvider key="user-a" userId="user-a">
      <StoreProbe />
      <DraftAutosave />
      <DraftScope draftId={null} page>
        <span />
      </DraftScope>
    </TextEditorProvider>,
    { wrapper: trpc.wrapper },
  )
  act(() => {
    heldStore().get(null)?.setContent(bodyOf('Typed, not saved yet'))
  })
  const id = heldStore().get(null)?.saveQueue?.id
  await act(async () => {
    await vi.advanceTimersByTimeAsync(COPY_WRITE_INTERVAL_MS)
    for (let turn = 0; turn < 30; turn++) {
      await new Promise<void>((resolve) => {
        setImmediate(resolve)
      })
    }
  })

  expect(id).toMatch(ULID)
  expect(window.location.pathname).toBe(`/create/${String(id)}`)
  expect(heldStore().get(null)?.getSnapshot().draftId).toBeNull()
  vi.unstubAllGlobals()
})

describe('the recovery copy at the page’s edges (#73; planted a1, a2, a3)', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  test('pagehide writes the copies before it flushes', () => {
    const write = vi.spyOn(DraftStore.prototype, 'writeCopiesNow')
    const flush = vi.spyOn(DraftStore.prototype, 'flushAll')
    renderAutosave()
    write.mockClear()
    flush.mockClear()

    window.dispatchEvent(new Event('pagehide'))
    expect(write).toHaveBeenCalledOnce()
    expect(flush).toHaveBeenCalledOnce()
    expect(write.mock.invocationCallOrder[0]).toBeLessThan(flush.mock.invocationCallOrder[0] ?? 0)
  })

  test('the tab going hidden writes the copies before it flushes; going visible does neither', () => {
    const write = vi.spyOn(DraftStore.prototype, 'writeCopiesNow')
    const flush = vi.spyOn(DraftStore.prototype, 'flushAll')
    renderAutosave()
    write.mockClear()
    flush.mockClear()
    const visibility = vi.spyOn(document, 'visibilityState', 'get')

    visibility.mockReturnValue('visible')
    document.dispatchEvent(new Event('visibilitychange'))
    expect(write).not.toHaveBeenCalled()
    expect(flush).not.toHaveBeenCalled()

    visibility.mockReturnValue('hidden')
    document.dispatchEvent(new Event('visibilitychange'))
    expect(write).toHaveBeenCalledOnce()
    expect(flush).toHaveBeenCalledOnce()
    expect(write.mock.invocationCallOrder[0]).toBeLessThan(flush.mock.invocationCallOrder[0] ?? 0)
  })

  test('turning saving on prunes the copies older than 30 days', async () => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
    })
    const factory = new IDBFactory()
    vi.stubGlobal('indexedDB', factory)
    vi.stubGlobal('IDBKeyRange', IDBKeyRange)
    const backend = { factory, keyRange: IDBKeyRange }
    const longAgo = Date.now() - COPY_MAX_AGE_MS - 1
    await createDraftCopies({ backend, userId: 'user-a', now: () => longAgo }).write(
      copyWrite('01JFOLD0000000000000000001'),
    )
    expect(await rawCopies(backend)).toHaveLength(1)
    const trpc = createTestTRPC()
    render(
      <TextEditorProvider key="user-a" userId="user-a">
        <StoreProbe />
        <DraftAutosave />
      </TextEditorProvider>,
      { wrapper: trpc.wrapper },
    )
    await act(async () => {
      for (let turn = 0; turn < 30; turn++) {
        await new Promise<void>((resolve) => {
          setImmediate(resolve)
        })
      }
    })
    expect(await rawCopies(backend)).toEqual([])
  })
})
