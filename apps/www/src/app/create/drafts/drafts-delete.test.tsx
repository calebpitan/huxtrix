import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'

import { type Mock, afterEach, beforeEach, expect, test, vi } from 'vitest'

import { forgetDeletedDrafts, isDraftDeleted } from '@/compositions/drafts/deleted-drafts'
import type { PausedSaving } from '@/compositions/drafts/draft-joins'
import type { DraftListItem } from '@/compositions/drafts/draft-list'

import { DRAFT_LIST_KEY } from '../../../../test/drafts-key'
import { mockNextNavigation, router } from '../../../../test/next-navigation'
import { type TestTRPC, createTestTRPC } from '../../../../test/trpc'
import { DraftsList } from './DraftsList'

vi.mock('next/navigation', () => mockNextNavigation())

// A wide window, so the confirmation is the floating dialog (Radix): the phone's sheet needs a
// layout jsdom does not have.
vi.mock('@/hooks/use-breakpoint', () => ({ useCurrentBreakpoint: () => 'lg' }))
vi.mock('@/hooks/use-mounted', () => ({ useMounted: () => true }))

const joins = vi.hoisted(() => ({
  saveNow: vi.fn(),
  subscribeSaved: vi.fn(() => () => undefined),
  pauseSaving: vi.fn<(id: string) => Promise<PausedSaving>>(),
}))
vi.mock('@/compositions/drafts/draft-joins', () => ({ useDraftListJoins: () => joins }))

const draft = (n: number, title = `Draft ${n}`): DraftListItem => ({
  id: `01JF00000000000000000000${String(n).padStart(2, '0')}`,
  type: 'article',
  title,
  updatedAt: new Date(Date.now() - n * 60_000),
})
const one = draft(1, 'On engines')
const two = draft(2)

let paused: { resume: Mock<() => void>; drop: Mock<() => void> }

beforeEach(() => {
  paused = { resume: vi.fn<() => void>(), drop: vi.fn<() => void>() }
  joins.pauseSaving.mockImplementation(() => Promise.resolve(paused))
  forgetDeletedDrafts()
})

afterEach(() => {
  vi.clearAllMocks()
})

function renderPage(): TestTRPC {
  const trpc = createTestTRPC()
  trpc.queryClient.setQueryData(DRAFT_LIST_KEY, [one, two])
  render(<DraftsList />, { wrapper: trpc.wrapper })
  return trpc
}

/** Opens the confirmation from the row's button, focused first as a keyboard user's would be. */
function askToDelete(name = 'Delete “On engines”') {
  const button = screen.getByRole('button', { name })
  button.focus()
  fireEvent.click(button)
  return button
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
  const opener = askToDelete()

  const dialog = await screen.findByRole('dialog', { name: 'Delete “On engines”?' })
  expect(within(dialog).getByText('This can’t be undone.')).toBeTruthy()
  expect(dialog.contains(document.activeElement)).toBe(true)

  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(document.activeElement).toBe(opener)
  expect(trpc.callsTo('draft.delete')).toHaveLength(0)
  expect(joins.pauseSaving).not.toHaveBeenCalled()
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
] as const)('%s: the row leaves only then, nothing saves the draft again', async ([, answer]) => {
  const trpc = renderPage()
  askToDelete()
  fireEvent.click(await screen.findByRole('button', { name: 'Delete' }))

  const call = await deleteCall(trpc)
  expect(call.input).toEqual({ id: one.id })
  expect(rowIds()).toContain(`/create/${one.id}`)
  expect(screen.getByText('Deleting…')).toBeTruthy()

  act(() => answer(call))

  await waitFor(() => expect(rowIds()).toEqual([`/create/${two.id}`]))
  expect(paused.drop).toHaveBeenCalledOnce()
  expect(paused.resume).not.toHaveBeenCalled()
  expect(isDraftDeleted(one.id)).toBe(true)
  expect(router.refresh).toHaveBeenCalledOnce()
  expect(trpc.queryClient.getQueryState(DRAFT_LIST_KEY)?.isInvalidated).toBe(true)
  expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Drafts' }))
  expect(screen.getByRole('status').textContent).toBe('Deleted “On engines”.')
})

test('a failed delete leaves the row, says so, and lets the draft save again', async () => {
  const trpc = renderPage()
  askToDelete()
  fireEvent.click(await screen.findByRole('button', { name: 'Delete' }))

  const call = await deleteCall(trpc)
  act(() => call.reject())

  expect((await screen.findByRole('alert')).textContent).toBe(
    'Couldn’t delete “On engines”. Try again.',
  )
  expect(rowIds()).toEqual([`/create/${one.id}`, `/create/${two.id}`])
  expect(screen.getByRole('status').textContent).toBe('')
  expect(paused.resume).toHaveBeenCalledOnce()
  expect(paused.drop).not.toHaveBeenCalled()
  expect(isDraftDeleted(one.id)).toBe(false)
  expect(router.refresh).not.toHaveBeenCalled()
})

test("the delete waits until this tab's saves of the draft have stopped", async () => {
  let release: (value: PausedSaving) => void = () => undefined
  joins.pauseSaving.mockImplementation(
    () =>
      new Promise((resolve) => {
        release = resolve
      }),
  )
  const trpc = renderPage()
  askToDelete()
  fireEvent.click(await screen.findByRole('button', { name: 'Delete' }))

  await waitFor(() => expect(joins.pauseSaving).toHaveBeenCalledExactlyOnceWith(one.id))
  expect(trpc.callsTo('draft.delete')).toHaveLength(0)

  act(() => release(paused))
  await deleteCall(trpc)
})
