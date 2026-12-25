import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'

import { type Mock, afterEach, beforeEach, expect, test, vi } from 'vitest'

import { forgetDeletedDrafts } from '@/compositions/drafts/deleted-drafts'
import type { PausedSaving } from '@/compositions/drafts/draft-joins'
import type { DraftListItem } from '@/compositions/drafts/draft-list'

import { DRAFT_LIST_KEY } from '../../../../test/drafts-key'
import { mockNextNavigation } from '../../../../test/next-navigation'
import { finishSheetTravel } from '../../../../test/silk-sheet'
import { type TestTRPC, createTestTRPC } from '../../../../test/trpc'
import { DraftsList } from './DraftsList'

vi.mock('next/navigation', () => mockNextNavigation())

// A phone: the confirmation is the bottom sheet. Silk's own sheet never travels in jsdom, so the
// stand-in keeps its focus rules and its inert page (see test/silk-sheet.tsx).
vi.mock('@/hooks/use-breakpoint', () => ({ useCurrentBreakpoint: () => 'base' }))
vi.mock('@/hooks/use-mounted', () => ({ useMounted: () => true }))
vi.mock('@silk-hq/components', () => import('../../../../test/silk-sheet'))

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
  act(() => finishSheetTravel())
  vi.clearAllMocks()
})

function renderPage(): TestTRPC {
  const trpc = createTestTRPC()
  trpc.queryClient.setQueryData(DRAFT_LIST_KEY, [one, two])
  render(<DraftsList />, { wrapper: trpc.wrapper })
  return trpc
}

function askToDelete() {
  const button = screen.getByRole('button', { name: 'Delete “On engines”' })
  button.focus()
  fireEvent.click(button)
  return button
}

async function confirmDelete(trpc: TestTRPC) {
  const dialog = await screen.findByRole('dialog', { name: 'Delete “On engines”?' })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))
  await waitFor(() => expect(trpc.callsTo('draft.delete')).toHaveLength(1))
  const call = trpc.callsTo('draft.delete')[0]
  if (!call) throw new Error('no call')
  return call
}

const heading = () => screen.getByRole('heading', { name: 'Drafts', level: 1 })

test('the sheet takes focus when it opens, and Cancel gives it back once it has gone', async () => {
  renderPage()
  const opener = askToDelete()

  const dialog = await screen.findByRole('dialog', { name: 'Delete “On engines”?' })
  await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true))

  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
  act(() => finishSheetTravel())

  expect(screen.queryByRole('dialog')).toBeNull()
  expect(document.activeElement).toBe(opener)
})

test('a delete answered while the sheet is still closing leaves focus on the heading', async () => {
  const trpc = renderPage()
  askToDelete()
  const call = await confirmDelete(trpc)

  // The page is inert until the sheet's closing travel ends: the heading cannot take focus yet.
  act(() => call.resolve(undefined))
  await waitFor(() => expect(screen.queryByRole('link', { name: /On engines/ })).toBeNull())

  act(() => finishSheetTravel())
  expect(document.activeElement).toBe(heading())
})

test('a delete answered after the sheet has closed leaves focus on the heading', async () => {
  const trpc = renderPage()
  askToDelete()
  const call = await confirmDelete(trpc)

  act(() => finishSheetTravel())
  act(() => call.resolve(undefined))

  await waitFor(() => expect(document.activeElement).toBe(heading()))
})
