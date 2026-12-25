import { act, render } from '@testing-library/react'

import { type MockInstance, afterEach, beforeEach, expect, test, vi } from 'vitest'

import { DraftScope } from '@/compositions/editor/DraftScope'
import { TextEditorProvider } from '@/compositions/editor/TextEditorProvider'
import { SAVE_DELAY_MS } from '@/compositions/editor/draft-save-queue'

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

test('saved while Back had left the entry (the leave prompt open): addressed once the entry is back, never another', async () => {
  const { trpc } = renderAutosave()
  act(() => {
    heldStore().get(null)?.updateDraft({ title: 'Typed, then Back' })
  })
  const entry: unknown = window.history.state
  await act(() => vi.advanceTimersByTimeAsync(SAVE_DELAY_MS))
  const [save] = trpc.callsTo('draft.save')
  const input = save?.input as { id: string }

  // Back: the location is the previous entry while the prompt is open.
  window.history.replaceState({ other: true }, '', '/')
  await act(async () => {
    save?.resolve({ status: 'applied', id: input.id, revision: 1 })
    await vi.advanceTimersByTimeAsync(0)
  })
  expect(window.location.pathname).toBe('/')

  // Another /create entry pops in first (it records no draft): left alone.
  window.history.replaceState(null, '', '/create')
  window.dispatchEvent(new PopStateEvent('popstate', { state: null }))
  await act(() => vi.advanceTimersByTimeAsync(0))
  expect(window.location.pathname).toBe('/create')

  // The author stays: the guard restores the draft's entry.
  window.history.replaceState(entry, '', '/create')
  window.dispatchEvent(new PopStateEvent('popstate', { state: entry }))
  await act(() => vi.advanceTimersByTimeAsync(0))
  expect(window.location.pathname).toBe(`/create/${input.id}`)
})
