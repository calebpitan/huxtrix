import { makeQueryClient } from '@hux/trpc/react'
import { act, render, screen, waitFor } from '@testing-library/react'

import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { SAVED_AT } from '../../../test/draft-saving'
import { DRAFT_LIST_KEY } from '../../../test/drafts-key'
import { createDraftsStore } from '../../../test/drafts-store'
import { createTestTRPC } from '../../../test/trpc'
import { DraftListSync } from './DraftListSync'
import { type DraftListItem, useDraftList } from './draft-list'

const at = (iso: string) => new Date(`2026-12-${iso}Z`)
const A: DraftListItem = {
  id: '01JF000000000000000000000A',
  type: 'article',
  title: 'A',
  updatedAt: at('17T10:00:00'),
}
const B: DraftListItem = {
  id: '01JF000000000000000000000B',
  type: 'article',
  title: 'B',
  updatedAt: at('16T10:00:00'),
}

/** The list as a reader shows it: each row's title, newest first. */
function ListTitles() {
  const { drafts } = useDraftList()
  return <p data-testid="list">{drafts.map((draft) => draft.title).join(' | ')}</p>
}
const shown = () => screen.getByTestId('list').textContent

let drafts: ReturnType<typeof createDraftsStore>

beforeEach(() => {
  // The fake transport settles its answers through the timers; they still run in real time.
  vi.useFakeTimers({ shouldAdvanceTime: true })
})

afterEach(() => {
  drafts.stop()
  vi.useRealTimers()
})

/** The create layout's store saving through the fake, the sync, and a list on screen. */
function renderSynced() {
  // The app's client: the fresh list is not read again on mount.
  const trpc = createTestTRPC({ queryClient: makeQueryClient() })
  trpc.queryClient.setQueryData(DRAFT_LIST_KEY, [A, B])
  drafts = createDraftsStore(trpc)
  render(
    <>
      <DraftListSync />
      <ListTitles />
    </>,
    { wrapper: drafts.wrapper },
  )
  return { trpc, store: drafts.start() }
}

test('a later save of a listed draft moves its row to the top with the saved title', async () => {
  const { trpc } = renderSynced()
  expect(shown()).toBe('A | B')

  drafts.hold(B, { saving: true })
  await waitFor(() => expect(drafts.fake.calls).toHaveLength(1))
  const save = drafts.fake.calls[0]
  if (!save) throw new Error('no save')
  await act(() => save.answer(drafts.fake.applied(save.request)))

  expect(shown()).toBe('B, changed | A')
  expect(trpc.queryClient.getQueryData<DraftListItem[]>(DRAFT_LIST_KEY)?.[0]?.updatedAt).toEqual(
    SAVED_AT,
  )
  expect(trpc.callsTo('draft.list')).toHaveLength(0)
})

test('a new draft appears in the list after its first save, without a reload', async () => {
  const { trpc, store } = renderSynced()

  const fresh = store.open(null)
  fresh.updateDraft({ title: 'Brand new' })
  void fresh.flush()
  await waitFor(() => expect(drafts.fake.calls).toHaveLength(1))
  const save = drafts.fake.calls[0]
  if (!save) throw new Error('no save')
  await act(() => save.answer(drafts.fake.applied(save.request)))

  // A first save makes the list read again: a patch never invents a row.
  await waitFor(() => expect(trpc.callsTo('draft.list')).toHaveLength(1))
  const read = trpc.callsTo('draft.list')[0]
  const created: DraftListItem = {
    id: save.request.id,
    type: 'article',
    title: 'Brand new',
    updatedAt: SAVED_AT,
  }
  act(() => read?.resolve([created, A, B]))

  await waitFor(() => expect(shown()).toBe('Brand new | A | B'))
  fresh.disposeQueue()
})
