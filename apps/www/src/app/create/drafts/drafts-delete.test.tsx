import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'

import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { forgetDeletedDrafts, isDraftDeleted } from '@/compositions/drafts/deleted-drafts'
import type { DraftListItem } from '@/compositions/drafts/draft-list'

import { DRAFT_LIST_KEY } from '../../../../test/drafts-key'
import { createDraftsStore } from '../../../../test/drafts-store'
import { mockNextNavigation, router } from '../../../../test/next-navigation'
import { type TestTRPC, createTestTRPC } from '../../../../test/trpc'
import { DraftsList } from './DraftsList'

vi.mock('next/navigation', () => mockNextNavigation())

// A wide window, so the confirmation is the floating dialog (Radix). The phone's sheet is in
// drafts-delete-sheet.test.tsx.
vi.mock('@/hooks/use-breakpoint', () => ({ useCurrentBreakpoint: () => 'lg' }))
vi.mock('@/hooks/use-mounted', () => ({ useMounted: () => true }))

const draft = (n: number, title = `Draft ${n}`): DraftListItem => ({
  id: `01JF00000000000000000000${String(n).padStart(2, '0')}`,
  type: 'article',
  title,
  updatedAt: new Date(Date.now() - n * 60_000),
})
const one = draft(1, 'On engines')
const two = draft(2)

let drafts: ReturnType<typeof createDraftsStore>

beforeEach(() => {
  // The fake transport settles its answers through the timers; they still run in real time, so
  // Testing Library's waiting works.
  vi.useFakeTimers({ shouldAdvanceTime: true })
  forgetDeletedDrafts()
})

afterEach(() => {
  drafts.stop()
  vi.useRealTimers()
  vi.clearAllMocks()
})

/** The drafts page in the create layout's real store, which saves through a fake transport. */
function renderPage(): TestTRPC {
  const trpc = createTestTRPC()
  trpc.queryClient.setQueryData(DRAFT_LIST_KEY, [one, two])
  drafts = createDraftsStore(trpc)
  render(<DraftsList />, { wrapper: drafts.wrapper })
  drafts.start()
  return trpc
}

/** Opens the confirmation from the row's button, focused first as a keyboard user's would be. */
function askToDelete(name = 'Delete “On engines”') {
  const button = screen.getByRole('button', { name })
  button.focus()
  fireEvent.click(button)
  return button
}

async function confirm() {
  fireEvent.click(await screen.findByRole('button', { name: 'Delete' }))
}

async function deleteCall(trpc: TestTRPC) {
  await waitFor(() => expect(trpc.callsTo('draft.delete')).toHaveLength(1))
  const call = trpc.callsTo('draft.delete')[0]
  if (!call) throw new Error('no call')
  return call
}

const rowIds = () =>
  within(screen.getByRole('list'))
    .getAllByRole('link')
    .map((link) => link.getAttribute('href'))

test('the confirmation names the draft, keeps focus inside, and Cancel gives it back', async () => {
  const trpc = renderPage()
  const pause = vi.spyOn(drafts.start(), 'pauseSaving')
  const opener = askToDelete()

  const dialog = await screen.findByRole('dialog', { name: 'Delete “On engines”?' })
  expect(within(dialog).getByText('This can’t be undone.')).toBeTruthy()
  expect(dialog.contains(document.activeElement)).toBe(true)

  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  await waitFor(() => expect(document.activeElement).toBe(opener))
  expect(trpc.callsTo('draft.delete')).toHaveLength(0)
  expect(pause).not.toHaveBeenCalled()
})

test.for([
  ['done', (call: Awaited<ReturnType<typeof deleteCall>>) => call.resolve(undefined)],
  [
    'already gone (draft-not-found)',
    (call: Awaited<ReturnType<typeof deleteCall>>) =>
      call.reject('Draft not found.', {
        code: 'NOT_FOUND',
        httpStatus: 404,
        reason: 'draft-not-found',
      }),
  ],
] as const)('%s: the row leaves only then, and the draft leaves the store', async ([, answer]) => {
  const trpc = renderPage()
  // Opened earlier in the layout, with a change the author typed after its last save.
  const session = drafts.hold(one)
  session.updateDraft({ title: 'Typed, never sent' })
  // A page showing the draft leaves on the drop only for a draft already marked deleted.
  const dropped = vi.fn((id: string) => isDraftDeleted(id))
  drafts.start().onDrop(dropped)

  askToDelete()
  await confirm()

  const call = await deleteCall(trpc)
  expect(call.input).toEqual({ id: one.id })
  expect(rowIds()).toContain(`/create/${one.id}`)
  expect(screen.getByText('Deleting…')).toBeTruthy()

  act(() => answer(call))

  await waitFor(() => expect(rowIds()).toEqual([`/create/${two.id}`]))
  expect(drafts.start().get(one.id)).toBeUndefined()
  expect(dropped).toHaveBeenCalledExactlyOnceWith(one.id)
  expect(dropped).toHaveReturnedWith(true)
  expect(session.saveQueue).toBeNull()
  expect(drafts.fake.calls).toHaveLength(0)
  expect(isDraftDeleted(one.id)).toBe(true)
  expect(router.refresh).toHaveBeenCalledOnce()
  expect(trpc.queryClient.getQueryState(DRAFT_LIST_KEY)?.isInvalidated).toBe(true)
  await waitFor(() =>
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Drafts' })),
  )
  expect(screen.getByRole('status').textContent).toBe('Deleted “On engines”.')
})

test('a failed delete leaves the row, says so, and lets the draft save again', async () => {
  const trpc = renderPage()
  const session = drafts.hold(one)
  askToDelete()
  await confirm()

  const call = await deleteCall(trpc)
  act(() => call.reject())

  expect((await screen.findByRole('alert')).textContent).toBe(
    'Couldn’t delete “On engines”. Try again.',
  )
  expect(rowIds()).toEqual([`/create/${one.id}`, `/create/${two.id}`])
  expect(screen.getByRole('status').textContent).toBe('')
  expect(isDraftDeleted(one.id)).toBe(false)
  expect(router.refresh).not.toHaveBeenCalled()

  // Resumed: the store still holds it, and its next change is sent.
  expect(drafts.start().get(one.id)).toBe(session)
  session.updateDraft({ title: 'After the failed delete' })
  void session.flush()
  await waitFor(() => expect(drafts.fake.calls).toHaveLength(1))
  expect(drafts.fake.calls[0]?.request.id).toBe(one.id)
})

test('the delete waits until the save already on the wire is answered', async () => {
  const trpc = renderPage()
  drafts.hold(one, { saving: true })
  await waitFor(() => expect(drafts.fake.calls).toHaveLength(1))

  askToDelete()
  await confirm()
  // Paused: nothing is sent until the save in flight is answered.
  await act(() => Promise.resolve())
  expect(trpc.callsTo('draft.delete')).toHaveLength(0)

  const save = drafts.fake.calls[0]
  if (!save) throw new Error('no save')
  await act(() => save.answer(drafts.fake.applied(save.request)))
  await deleteCall(trpc)
})

test('a draft whose save is failing can still be deleted, after the retry on the wire', async () => {
  const trpc = renderPage()
  const session = drafts.hold(one, { saving: true })
  await waitFor(() => expect(drafts.fake.calls).toHaveLength(1))
  await act(() => drafts.fake.calls[0]?.answer({ kind: 'retry' }) ?? Promise.resolve())
  expect(session.saveQueue?.getStatus().phase).toBe('failed')

  // The page retries: the phase stays failed while that retry is in flight.
  void session.flush()
  await waitFor(() => expect(drafts.fake.calls).toHaveLength(2))
  expect(session.saveQueue?.getStatus().phase).toBe('failed')

  askToDelete()
  await confirm()
  await act(() => Promise.resolve())
  expect(trpc.callsTo('draft.delete')).toHaveLength(0)

  await act(() => drafts.fake.calls[1]?.answer({ kind: 'retry' }) ?? Promise.resolve())
  const call = await deleteCall(trpc)
  act(() => call.resolve(undefined))

  await waitFor(() => expect(rowIds()).toEqual([`/create/${two.id}`]))
  expect(drafts.start().get(one.id)).toBeUndefined()
  expect(session.saveQueue).toBeNull()
  expect(drafts.fake.calls).toHaveLength(2)
})
