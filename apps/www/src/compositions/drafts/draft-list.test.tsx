import { makeQueryClient, useTRPC } from '@hux/trpc/react'
import { HydrationBoundary, dehydrate, focusManager } from '@tanstack/react-query'
import { act, render, renderHook, screen, waitFor } from '@testing-library/react'

import { describe, expect, test } from 'vitest'

import { DRAFT_LIST_KEY } from '../../../test/drafts-key'
import { createTestTRPC } from '../../../test/trpc'
import {
  type DraftListItem,
  type DraftSavedEvent,
  applySavedDraft,
  removeFromDraftList,
  useDraftList,
} from './draft-list'

const at = (iso: string) => new Date(`2026-12-${iso}Z`)
const A: DraftListItem = {
  id: '01JF000000000000000000000A',
  type: 'article',
  title: 'A',
  updatedAt: at('17T10:00:00'),
}
const B: DraftListItem = {
  id: '01JF000000000000000000000B',
  type: 'post',
  title: '',
  updatedAt: at('16T10:00:00'),
}
const C: DraftListItem = {
  id: '01JF000000000000000000000C',
  type: 'article',
  title: 'C',
  updatedAt: at('15T10:00:00'),
}

/** The n-th call to draft.list, once React Query has sent it. */
async function listCall(trpc: ReturnType<typeof createTestTRPC>, n = 0) {
  await waitFor(() => expect(trpc.callsTo('draft.list')).toHaveLength(n + 1))
  const call = trpc.callsTo('draft.list')[n]
  if (!call) throw new Error('no call')
  return call
}

function ListState() {
  const { state, drafts } = useDraftList()
  return <p data-state={state}>{drafts.map((draft) => draft.id.slice(-1)).join(',')}</p>
}

describe('useDraftList', () => {
  test('loading until the server answers, then ready', async () => {
    const trpc = createTestTRPC()
    render(<ListState />, { wrapper: trpc.wrapper })
    expect(screen.getByRole('paragraph').dataset.state).toBe('loading')

    const call = await listCall(trpc)
    act(() => call.resolve([A, B]))
    await waitFor(() => expect(screen.getByRole('paragraph').dataset.state).toBe('ready'))
    expect(screen.getByRole('paragraph').textContent).toBe('A,B')
  })

  test('a failed read is an error, never an empty list', async () => {
    const trpc = createTestTRPC()
    render(<ListState />, { wrapper: trpc.wrapper })

    const call = await listCall(trpc)
    act(() => call.reject())
    await waitFor(() => expect(screen.getByRole('paragraph').dataset.state).toBe('error'))
  })

  test('a list the create layout sent is ready in the first render, with no call', () => {
    const server = makeQueryClient()
    server.setQueryData(DRAFT_LIST_KEY, [A])
    const browser = createTestTRPC({ queryClient: makeQueryClient() })

    render(
      <HydrationBoundary state={dehydrate(server)}>
        <ListState />
      </HydrationBoundary>,
      { wrapper: browser.wrapper },
    )

    expect(screen.getByRole('paragraph').dataset.state).toBe('ready')
    expect(browser.callsTo('draft.list')).toHaveLength(0)
  })

  test("the layout's answer on a refresh never puts an older list over a newer one", () => {
    // The server read before the browser's own last change (a delete took B out).
    const server = makeQueryClient()
    server.setQueryData(DRAFT_LIST_KEY, [A, B], { updatedAt: 1_000 })
    const browser = createTestTRPC({ queryClient: makeQueryClient() })
    browser.queryClient.setQueryData(DRAFT_LIST_KEY, [A], { updatedAt: 2_000 })

    render(
      <HydrationBoundary state={dehydrate(server)}>
        <ListState />
      </HydrationBoundary>,
      { wrapper: browser.wrapper },
    )

    expect(screen.getByRole('paragraph').textContent).toBe('A')
  })

  test('a tab back in focus asks again, even for a list read a moment ago', async () => {
    const trpc = createTestTRPC({ queryClient: makeQueryClient() })
    render(<ListState />, { wrapper: trpc.wrapper })
    const first = await listCall(trpc)
    act(() => first.resolve([A]))
    await waitFor(() => expect(screen.getByRole('paragraph').textContent).toBe('A'))

    act(() => {
      focusManager.setFocused(false)
      focusManager.setFocused(true)
    })

    await listCall(trpc, 1)
    focusManager.setFocused(undefined)
  })
})

function cacheTools(list?: DraftListItem[]) {
  const testTRPC = createTestTRPC()
  if (list) testTRPC.queryClient.setQueryData(DRAFT_LIST_KEY, list)
  const { result } = renderHook(() => useTRPC(), { wrapper: testTRPC.wrapper })
  return { ...testTRPC, trpcApi: result.current }
}

const savedC: DraftSavedEvent = {
  id: C.id,
  revision: 4,
  created: false,
  title: 'C, retitled',
  type: 'article',
  savedAt: at('17T12:00:00'),
}

describe('applySavedDraft', () => {
  test('moves the saved draft to the top with its title and time, and reads nothing now', async () => {
    // The app's client, so the fresh list is not read again on mount.
    const testTRPC = createTestTRPC({ queryClient: makeQueryClient() })
    const { queryClient } = testTRPC
    queryClient.setQueryData(DRAFT_LIST_KEY, [A, B, C])
    const trpcApi = renderHook(() => useTRPC(), { wrapper: testTRPC.wrapper }).result.current
    // A list on screen observes the query: marked stale without `refetchType: 'none'`, it would
    // be read again at once, on every save.
    render(<ListState />, { wrapper: testTRPC.wrapper })
    expect(screen.getByText('A,B,C')).toBeTruthy()
    expect(testTRPC.callsTo('draft.list')).toHaveLength(0)

    act(() => applySavedDraft(queryClient, trpcApi, savedC))

    expect(queryClient.getQueryData(DRAFT_LIST_KEY)).toEqual([
      { ...C, title: 'C, retitled', updatedAt: savedC.savedAt },
      A,
      B,
    ])
    // The observer has heard of the change, so a read it started would have been sent by now.
    expect(await screen.findByText('C,A,B')).toBeTruthy()
    expect(queryClient.getQueryState(DRAFT_LIST_KEY)?.isInvalidated).toBe(true)
    expect(queryClient.isFetching({ queryKey: DRAFT_LIST_KEY })).toBe(0)
    expect(testTRPC.callsTo('draft.list')).toHaveLength(0)
  })

  test('a list not in the cache is left alone', () => {
    const { queryClient, trpcApi } = cacheTools()

    applySavedDraft(queryClient, trpcApi, savedC)

    expect(queryClient.getQueryData(DRAFT_LIST_KEY)).toBeUndefined()
  })

  test.for([
    ['a draft the list does not hold', { ...savedC }, [A, B]],
    ['a first save', { ...savedC, created: true }, [A, B, C]],
  ] as const)('%s invalidates the list and invents no row', ([, event, list]) => {
    const { queryClient, trpcApi } = cacheTools([...list])

    applySavedDraft(queryClient, trpcApi, event)

    expect(queryClient.getQueryData(DRAFT_LIST_KEY)).toEqual(list)
    expect(queryClient.getQueryState(DRAFT_LIST_KEY)?.isInvalidated).toBe(true)
  })
})

test('removeFromDraftList takes the row out and leaves the others', () => {
  const { queryClient, trpcApi } = cacheTools([A, B, C])

  removeFromDraftList(queryClient, trpcApi, B.id)

  expect(queryClient.getQueryData(DRAFT_LIST_KEY)).toEqual([A, C])
})
