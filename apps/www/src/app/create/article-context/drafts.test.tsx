import { act, fireEvent, render, screen, within } from '@testing-library/react'

import { type Mock, afterEach, beforeEach, expect, onTestFinished, test, vi } from 'vitest'

import type { DraftListItem } from '@/compositions/drafts/draft-list'

import { createFakeSaving } from '../../../../test/draft-saving'
import { EditorTestProvider, createStoreProbe } from '../../../../test/editor'
import { mockNextNavigation, setNavigation } from '../../../../test/next-navigation'
import { draftsReturnPath, forgetDraftsReturn } from '../drafts-return'
import { ArticleDrafts } from './drafts'

vi.mock('next/navigation', () => mockNextNavigation())

const list = vi.hoisted(() => {
  const value: {
    state: 'loading' | 'ready' | 'error'
    drafts: DraftListItem[]
    retry: Mock<() => void>
  } = { state: 'ready', drafts: [], retry: vi.fn() }
  return value
})
vi.mock('@/compositions/drafts/draft-list', () => ({ useDraftList: () => list }))

// The joins are the real store's (draft-joins.ts).
const { StoreProbe, heldStore } = createStoreProbe()

const id = (n: number) => `01JF00000000000000000000${String(n).padStart(2, '0')}`
const row = (n: number, title = `Draft ${n}`): DraftListItem => ({
  id: id(n),
  type: 'article',
  title,
  updatedAt: new Date(Date.now() - n * 3_600_000),
})

beforeEach(() => {
  list.state = 'ready'
  list.drafts = []
  forgetDraftsReturn()
})

afterEach(() => {
  vi.clearAllMocks()
})

function renderPanel(openId: string | null = null) {
  setNavigation({ pathname: openId ? `/create/${openId}` : '/create' })
  render(
    <EditorTestProvider draftId={openId} draft={{ title: 'Open' }}>
      <StoreProbe />
      <ArticleDrafts />
    </EditorTestProvider>,
  )
}

function rowTitles() {
  const items = within(screen.getByRole('list')).getAllByRole('listitem')
  return items.map((item) => within(item).getByRole('link').firstChild?.textContent)
}

test('lists the three most recently edited drafts, newest first', () => {
  list.drafts = [row(1), row(2), row(3), row(4)]
  renderPanel()

  expect(rowTitles()).toEqual(['Draft 1', 'Draft 2', 'Draft 3'])
})

test('never lists the open draft: the next three instead', () => {
  list.drafts = [row(1), row(2), row(3), row(4)]
  renderPanel(id(2))

  expect(rowTitles()).toEqual(['Draft 1', 'Draft 3', 'Draft 4'])
})

test('a draft made on this page is not listed once its first save gives it an id', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  onTestFinished(() => {
    vi.useRealTimers()
  })
  const fake = createFakeSaving()
  const minted = '01JFNEW0000000000000000001'
  list.drafts = [{ ...row(1), id: minted, title: 'Open' }, row(2)]
  renderPanel()
  heldStore().enableSaving(fake.saving)
  const session = heldStore().get(null)
  act(() => {
    session?.updateDraft({ title: 'Open, now saved' })
  })
  void session?.flush()
  await act(() => fake.calls[0]?.answer(fake.applied(fake.calls[0].request)) ?? Promise.resolve())

  expect(session?.getSnapshot().draftId).toBe(minted)
  expect(rowTitles()).toEqual(['Draft 2'])
  session?.disposeQueue()
})

test('with no drafts at all: "No drafts yet", and no "View all" to an empty page', () => {
  renderPanel()

  expect(screen.getByText('No drafts yet')).toBeTruthy()
  expect(screen.queryByRole('list')).toBeNull()
  expect(screen.queryByRole('link', { name: 'View all' })).toBeNull()
})

test('when the only draft is the open one: "No other drafts", not "No drafts yet"', () => {
  list.drafts = [row(1)]
  renderPanel(id(1))

  expect(screen.getByText('No other drafts')).toBeTruthy()
  expect(screen.queryByText('No drafts yet')).toBeNull()
  // The page lists the open draft, and can delete it.
  expect(screen.getByRole('link', { name: 'View all' })).toBeTruthy()
})

test('while the list loads: a busy placeholder, and no "No drafts yet"', () => {
  list.state = 'loading'
  renderPanel()

  expect(screen.getByLabelText('Loading your drafts').getAttribute('aria-busy')).toBe('true')
  expect(screen.queryByText('No drafts yet')).toBeNull()
})

test('a failed read says so and offers to try again, never "No drafts yet"', () => {
  list.state = 'error'
  renderPanel()

  expect(screen.getByText('Couldn’t load your drafts.')).toBeTruthy()
  expect(screen.queryByText('No drafts yet')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(list.retry).toHaveBeenCalledOnce()
})

test("a row's link opens the draft, and sends the open draft's change at once", () => {
  list.drafts = [row(1), row(2)]
  renderPanel(id(2))
  const fake = createFakeSaving()
  heldStore().enableSaving(fake.saving)
  const open = heldStore().get(id(2))
  // Typed a moment ago: the save delay has not run out.
  open?.updateDraft({ title: 'Open, being typed' })
  expect(fake.calls).toHaveLength(0)

  const link = screen.getByRole('link', { name: /Draft 1/ })
  expect(link.getAttribute('href')).toBe(`/create/${id(1)}`)
  fireEvent.click(link)

  expect(fake.calls.map((call) => [call.request.id, call.request.changes.title])).toEqual([
    [id(2), 'Open, being typed'],
  ])
  open?.disposeQueue()
})

test('"View all" opens /create/drafts and remembers where it was followed from', () => {
  list.drafts = [row(1)]
  renderPanel(id(7))

  const viewAll = screen.getByRole('link', { name: 'View all' })
  expect(viewAll.getAttribute('href')).toBe('/create/drafts')
  fireEvent.click(viewAll)
  expect(draftsReturnPath()).toBe(`/create/${id(7)}`)
})
