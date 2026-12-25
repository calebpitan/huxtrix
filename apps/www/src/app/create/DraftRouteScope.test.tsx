import { useInsertionEffect } from 'react'

import { act, render, screen } from '@testing-library/react'

import { type Root, hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { TextEditorProvider, useTextEditor } from '@/compositions/editor/TextEditorProvider'
import { SAVE_DELAY_MS } from '@/compositions/editor/draft-save-queue'
import { initialDraft } from '@/compositions/editor/draft-store'
import type { LoadedDraft } from '@/compositions/editor/loaded-draft'
import {
  STALE_COPY_ANSWER_WAIT_MS,
  STALE_COPY_READ_DELAYS_MS,
  getSavedRevisions,
} from '@/compositions/editor/saved-revisions'

import { createFakeSaving } from '../../../test/draft-saving'
import { createStoreProbe } from '../../../test/editor'
import { router, setNavigation } from '../../../test/next-navigation'
import { DraftRouteScope } from './DraftRouteScope'
import { NEW_DRAFT_MARK_KEY, markNewDraftEntry } from './draft-address'

const { StoreProbe, heldStore } = createStoreProbe()

vi.mock('next/navigation', async () =>
  (await import('../../../test/next-navigation')).mockNextNavigation(),
)

/** The id the fake saving mints for the first new draft */
const SAVED = '01JFNEW0000000000000000001'

function DraftProbe() {
  const { draft, draftId } = useTextEditor()
  return <output data-testid="draft">{`${draftId ?? 'new'}:${draft.title}`}</output>
}

function renderScope(props: { draftId: string | null; loaded?: LoadedDraft; page?: boolean }) {
  const view = (next: typeof props) => (
    <TextEditorProvider>
      <StoreProbe />
      <DraftRouteScope {...next}>
        <DraftProbe />
      </DraftRouteScope>
    </TextEditorProvider>
  )
  const result = render(view(props))
  return { ...result, rerenderWith: (next: typeof props) => result.rerender(view(next)) }
}

/** Types `title` into the new draft and lets its first save be applied: it is saved as `SAVED`. */
async function saveNewDraft(title: string) {
  const fake = createFakeSaving()
  heldStore().enableSaving(fake.saving)
  const session = heldStore().open(null)
  act(() => {
    session.updateDraft({ title })
  })
  await act(() => vi.advanceTimersByTimeAsync(SAVE_DELAY_MS))
  const call = fake.calls[0]
  if (!call) throw new Error('The first save was not sent')
  await act(() => call.answer(fake.applied(call.request)))
  expect(session.getSnapshot().draftId).toBe(SAVED)
}

function loadedAt(id: string, revision: number, title = 'Stored'): LoadedDraft {
  return {
    id,
    revision,
    type: 'article',
    title,
    subtitle: '',
    body: [],
    bodyFormat: 1,
    spaceId: null,
    tags: [],
    visibility: 'everyone',
    rewardsEnabled: true,
    coverAssetId: null,
    media: [],
    images: { images: [], complete: true },
  }
}

/** Roots a test hydrated: unmounted after it, whether it passed or not. */
const hydratedRoots: (() => void)[] = []

afterEach(() => {
  for (const end of hydratedRoots.splice(0)) end()
  vi.useRealTimers()
  // The entries a test wrote must not reach the next one.
  window.history.replaceState(null, '', '/')
})

describe('the new draft', () => {
  test('at /create with nothing saved: shows the empty draft', () => {
    setNavigation({ pathname: '/create' })
    renderScope({ draftId: null, page: true })
    expect(screen.getByTestId('draft').textContent).toBe('new:')
  })

  test('re-addressed to /create/<id> by its first save: the same session, not remounted', async () => {
    vi.useFakeTimers()
    setNavigation({ pathname: '/create' })
    const view = renderScope({ draftId: null, page: true })
    await saveNewDraft('Kept')
    const before = screen.getByTestId('draft')

    setNavigation({ pathname: `/create/${SAVED}` })
    view.rerenderWith({ draftId: null, page: true })

    expect(screen.getByTestId('draft')).toBe(before)
    expect(before.textContent).toBe(`${SAVED}:Kept`)
    expect(router.replace).not.toHaveBeenCalled()
  })

  test('back at /create after a save (the "+" link): starts an empty draft, keeps the saved one', async () => {
    vi.useFakeTimers()
    setNavigation({ pathname: '/create' })
    const view = renderScope({ draftId: null, page: true })
    await saveNewDraft('Saved one')
    const saved = heldStore().get(null)

    // The link pushes a new entry: it records no draft.
    window.history.pushState(null, '', '/create')
    setNavigation({ pathname: '/create' })
    view.rerenderWith({ draftId: null, page: true })

    expect(screen.getByTestId('draft').textContent).toBe('new:')
    expect(heldStore().get(null)).not.toBe(saved)
    expect(heldStore().get(SAVED)).toBe(saved)
  })

  test('at a draft address the store does not hold as the new draft: nothing editable; the page asks the server', () => {
    setNavigation({ pathname: `/create/${SAVED}`, window: true })
    renderScope({ draftId: null, page: true })

    expect(screen.queryByTestId('draft')).toBeNull()
    expect(router.replace).toHaveBeenCalledExactlyOnceWith(window.location.href)
  })

  test('the same, in a slot: nothing editable, and only the page asks', () => {
    setNavigation({ pathname: `/create/${SAVED}` })
    renderScope({ draftId: null })

    expect(screen.queryByTestId('draft')).toBeNull()
    expect(router.replace).not.toHaveBeenCalled()
  })
})

describe('Back or Forward to the /create entry a draft was written on', () => {
  /**
   * Saving as the app wires it for the history: the minted id is recorded in the entry the draft
   * is written on (`DraftAutosave`'s `onMinted`). Here every session is the page's.
   */
  function enableSavingWithMarks() {
    const fake = createFakeSaving()
    fake.saving.onMinted = (_session, id) => {
      markNewDraftEntry(id, window)
    }
    heldStore().enableSaving(fake.saving)
    return fake
  }

  test('Next before the first save was answered, then Back: the draft, not an empty editor', async () => {
    vi.useFakeTimers()
    window.history.replaceState(null, '', '/create')
    setNavigation({ pathname: '/create' })
    const view = renderScope({ draftId: null, page: true })
    const fake = enableSavingWithMarks()
    act(() => {
      heldStore().get(null)?.updateDraft({ title: 'Typed on /create' })
    })
    const entry: unknown = window.history.state
    expect(entry).toMatchObject({ [NEW_DRAFT_MARK_KEY]: SAVED })

    // Next pushes the publish step; the first save is answered there.
    window.history.pushState(null, '', '/create/publish')
    await act(() => vi.advanceTimersByTimeAsync(SAVE_DELAY_MS))
    const [call] = fake.calls
    if (!call) throw new Error('expected the first save')
    await act(() => call.answer(fake.applied(call.request)))

    // Back: the entry still says /create. The store holds the draft: moved silently, once this
    // commit's effects (the router's among them) have run.
    window.history.replaceState(entry, '', '/create')
    setNavigation({ pathname: '/create' })
    view.rerenderWith({ draftId: null, page: true })
    expect(window.location.pathname).toBe('/create')
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(window.location.pathname).toBe(`/create/${SAVED}`)
    expect(router.replace).not.toHaveBeenCalled()

    setNavigation({ pathname: `/create/${SAVED}` })
    view.rerenderWith({ draftId: null, page: true })
    expect(screen.getByTestId('draft').textContent).toBe(`${SAVED}:Typed on /create`)
  })

  test('Back before the answer: the same draft, as it is, at /create', () => {
    vi.useFakeTimers()
    window.history.replaceState(null, '', '/create')
    setNavigation({ pathname: '/create' })
    const view = renderScope({ draftId: null, page: true })
    enableSavingWithMarks()
    act(() => {
      heldStore().get(null)?.updateDraft({ title: 'Not answered yet' })
    })
    const entry: unknown = window.history.state
    window.history.pushState(null, '', '/create/publish')

    window.history.replaceState(entry, '', '/create')
    view.rerenderWith({ draftId: null, page: true })
    expect(window.location.pathname).toBe('/create')
    expect(screen.getByTestId('draft').textContent).toBe('new:Not answered yet')
  })

  test('a new layout (left for Home, then Back): the page goes to its draft through the router', () => {
    // The entry records a draft this store does not hold: the store is new.
    window.history.replaceState({ [NEW_DRAFT_MARK_KEY]: SAVED }, '', '/create')
    setNavigation({ pathname: '/create' })
    renderScope({ draftId: null, page: true })
    expect(screen.queryByTestId('draft')).toBeNull()
    // A navigation: the router moves the address and the server answers for it. No silent write.
    expect(router.replace).toHaveBeenCalledExactlyOnceWith(`/create/${SAVED}`)
    expect(window.location.pathname).toBe('/create')
  })

  test("the publish step of such an entry goes to the draft's publish step", () => {
    window.history.replaceState({ [NEW_DRAFT_MARK_KEY]: SAVED }, '', '/create/publish')
    setNavigation({ pathname: '/create/publish' })
    renderScope({ draftId: null, page: true })
    expect(router.replace).toHaveBeenCalledExactlyOnceWith(`/create/${SAVED}/publish`)
  })

  test("a full load of a marked entry: the first client render is the server's, then the router moves it", async () => {
    window.history.replaceState(null, '', '/create')
    setNavigation({ pathname: '/create' })
    // What the scope draws on the client, render by render.
    const drawn: string[] = []
    function DrawnProbe() {
      const { draft, draftId } = useTextEditor()
      if (typeof window !== 'undefined' && hydrating)
        drawn.push(`${draftId ?? 'new'}:${draft.title}`)
      return <DraftProbe />
    }
    let hydrating = false
    const tree = (
      <TextEditorProvider>
        <DraftRouteScope draftId={null} page>
          <DrawnProbe />
        </DraftRouteScope>
      </TextEditorProvider>
    )
    // The server renders the empty new draft: it has no history.
    const html = renderToString(tree)
    expect(html).toContain('new:')
    // The browser's entry records the draft (the server never sees it).
    window.history.replaceState({ [NEW_DRAFT_MARK_KEY]: SAVED }, '', '/create')
    const container = document.createElement('div')
    container.innerHTML = html
    document.body.append(container)
    const recoverable = vi.fn()
    let root: Root | undefined
    hydrating = true
    await act(async () => {
      root = hydrateRoot(container, tree, { onRecoverableError: recoverable })
      await Promise.resolve()
    })
    // The first client render drew what the server sent (no #418), then the entry's mark moved it.
    expect(drawn[0]).toBe('new:')
    expect(recoverable).not.toHaveBeenCalled()
    expect(router.replace).toHaveBeenCalledExactlyOnceWith(`/create/${SAVED}`)
    act(() => {
      root?.unmount()
    })
    container.remove()
  })

  test('the "+" and a typed /create (an entry that records no draft): an empty new draft', async () => {
    vi.useFakeTimers()
    window.history.replaceState(null, '', '/create')
    setNavigation({ pathname: '/create' })
    const view = renderScope({ draftId: null, page: true })
    await saveNewDraft('Saved one')
    window.history.pushState(null, '', '/create')
    view.rerenderWith({ draftId: null, page: true })
    expect(screen.getByTestId('draft').textContent).toBe('new:')
    expect(window.location.pathname).toBe('/create')
  })
})

describe('a stored draft', () => {
  test('another draft in the same place starts its own wait', async () => {
    vi.useFakeTimers()
    const first = '01JFROUTE00000000000000030'
    const second = '01JFROUTE00000000000000031'
    const record = getSavedRevisions()
    for (const id of [first, second]) {
      record.settle(id, 2)
      record.markUnsettled(id)
    }
    const view = renderScope({ draftId: first, loaded: loadedAt(first, 2), page: true })
    await act(() => vi.advanceTimersByTimeAsync(STALE_COPY_READ_DELAYS_MS[0]))
    expect(router.refresh).toHaveBeenCalledOnce()

    // The page moves to another draft while the first one waits: its wait starts from the first read.
    view.rerenderWith({ draftId: second, loaded: loadedAt(second, 2), page: true })
    expect(screen.queryByTestId('draft')).toBeNull()
    await act(() => vi.advanceTimersByTimeAsync(STALE_COPY_READ_DELAYS_MS[0]))
    expect(router.refresh).toHaveBeenCalledTimes(2)
  })

  test('no record of a save: loads the copy', () => {
    const id = '01JFROUTE00000000000000010'
    renderScope({ draftId: id, loaded: loadedAt(id, 2), page: true })
    expect(screen.getByTestId('draft').textContent).toBe(`${id}:Stored`)
  })

  test('a copy older than a save this tab sent: nothing editable, read again, then load', async () => {
    vi.useFakeTimers()
    const id = '01JFROUTE00000000000000011'
    const record = getSavedRevisions()
    record.settle(id, 2)
    record.markUnsettled(id)

    const view = renderScope({ draftId: id, loaded: loadedAt(id, 2), page: true })
    expect(screen.queryByTestId('draft')).toBeNull()

    for (const delay of STALE_COPY_READ_DELAYS_MS) {
      await act(() => vi.advanceTimersByTimeAsync(delay))
      view.rerenderWith({ draftId: id, loaded: loadedAt(id, 2), page: true })
    }
    expect(router.refresh).toHaveBeenCalledTimes(STALE_COPY_READ_DELAYS_MS.length)

    // The bound has passed: what the server has is loaded, and the tab's record follows it.
    expect(screen.getByTestId('draft').textContent).toBe(`${id}:Stored`)
    expect(record.get(id)).toEqual({ revision: 2, unsettled: false })
  })

  test('a newer copy arriving on a read again is loaded at once', async () => {
    vi.useFakeTimers()
    const id = '01JFROUTE00000000000000012'
    const record = getSavedRevisions()
    record.settle(id, 3)

    const view = renderScope({ draftId: id, loaded: loadedAt(id, 2, 'Old'), page: true })
    expect(screen.queryByTestId('draft')).toBeNull()
    await act(() => vi.advanceTimersByTimeAsync(STALE_COPY_READ_DELAYS_MS[0]))
    expect(router.refresh).toHaveBeenCalledOnce()

    view.rerenderWith({ draftId: id, loaded: loadedAt(id, 3, 'New'), page: true })
    expect(screen.getByTestId('draft').textContent).toBe(`${id}:New`)
  })

  test('a session with unsaved changes is shown at once, whatever the record says', () => {
    const id = '01JFROUTE00000000000000013'
    const view = renderScope({ draftId: null, page: true })
    const session = heldStore().open(id, {
      revision: 5,
      read: () => ({
        draft: { ...initialDraft, title: 'Held' },
        revision: 5,
        stored: { coverAssetId: null, media: [] },
        bodyIssue: null,
      }),
    })
    act(() => {
      session.updateDraft({ title: 'Held, typed' })
    })
    getSavedRevisions().settle(id, 9)

    view.rerenderWith({ draftId: id, loaded: loadedAt(id, 5), page: true })
    expect(screen.getByTestId('draft').textContent).toBe(`${id}:Held, typed`)
    expect(router.refresh).not.toHaveBeenCalled()
  })

  test('a save of its own out (the publish step and back): shown at once, no read again', async () => {
    vi.useFakeTimers()
    const id = '01JFROUTE00000000000000014'
    const fake = createFakeSaving()
    const step = (name: string) => (
      <TextEditorProvider>
        <StoreProbe />
        <DraftRouteScope key={name} draftId={id} loaded={loadedAt(id, 2)} page>
          <DraftProbe />
        </DraftRouteScope>
      </TextEditorProvider>
    )
    const view = render(step('edit'))
    heldStore().enableSaving({ ...fake.saving, record: getSavedRevisions() })
    const session = heldStore().get(id)
    act(() => {
      session?.updateDraft({ title: 'Typed' })
    })
    await act(() => vi.advanceTimersByTimeAsync(SAVE_DELAY_MS))
    expect(fake.calls).toHaveLength(1)
    expect(getSavedRevisions().get(id)).toEqual({ revision: 2, unsettled: true })

    // To the publish step and back while the save is out: each scope is a new one.
    view.rerender(step('publish'))
    view.rerender(step('edit-again'))
    expect(screen.getByTestId('draft').textContent).toBe(`${id}:Typed`)
    await act(() => vi.advanceTimersByTimeAsync(STALE_COPY_READ_DELAYS_MS[0]))
    expect(router.refresh).not.toHaveBeenCalled()
  })
})

describe('a stored draft after a full load (hydration), the record ahead of the copy', () => {
  /** Two scopes of the draft: another one (as the app bar's) first, then the page's. */
  function stored(loaded: LoadedDraft) {
    return (
      <TextEditorProvider>
        <StoreProbe />
        <DraftRouteScope draftId={loaded.id} loaded={loaded}>
          <DraftProbe />
        </DraftRouteScope>
        <DraftRouteScope draftId={loaded.id} loaded={loaded} page>
          <DraftProbe />
        </DraftRouteScope>
      </TextEditorProvider>
    )
  }

  const titles = () => screen.queryAllByTestId('draft').map((node) => node.textContent)

  /** Renders `loaded` on the server, then hydrates it; the record is unsettled at its revision. */
  async function hydrateStored(loaded: LoadedDraft, options: { record?: 'as-it-is' } = {}) {
    const record = getSavedRevisions()
    if (options.record !== 'as-it-is') {
      record.settle(loaded.id, loaded.revision)
      record.markUnsettled(loaded.id)
    }
    window.history.replaceState(null, '', `/create/${loaded.id}`)
    setNavigation({ pathname: `/create/${loaded.id}` })
    const container = document.createElement('div')
    container.innerHTML = renderToString(stored(loaded))
    document.body.append(container)
    let root: Root | undefined
    await act(async () => {
      root = hydrateRoot(container, stored(loaded))
      await Promise.resolve()
    })
    if (!root) throw new Error('Not hydrated')
    const hydrated = root
    const end = () => {
      act(() => {
        hydrated.unmount()
      })
      container.remove()
    }
    hydratedRoots.push(end)
    return {
      record,
      /** The page goes (a reload): its root unmounts now. */
      end: () => {
        hydratedRoots.splice(hydratedRoots.indexOf(end), 1)
        end()
      },
      render: (next: LoadedDraft) =>
        act(() => {
          hydrated.render(stored(next))
        }),
    }
  }

  test('a copy that may be older than the save: nothing drawn, read again, the newer copy shown', async () => {
    vi.useFakeTimers()
    const id = '01JFROUTE00000000000000020'
    const page = await hydrateStored(loadedAt(id, 2, 'Old'))
    expect(titles()).toEqual([])

    await act(() => vi.advanceTimersByTimeAsync(STALE_COPY_READ_DELAYS_MS[0]))
    expect(router.refresh).toHaveBeenCalledOnce()

    page.render(loadedAt(id, 3, 'New'))
    expect(titles()).toEqual([`${id}:New`, `${id}:New`])
    expect(page.record.get(id)).toEqual({ revision: 3, unsettled: false })
  })

  test('the copy still the same after the three reads: it is loaded and the record settled', async () => {
    vi.useFakeTimers()
    const id = '01JFROUTE00000000000000021'
    const page = await hydrateStored(loadedAt(id, 2, 'Old'))
    expect(titles()).toEqual([])

    for (const delay of STALE_COPY_READ_DELAYS_MS) {
      await act(() => vi.advanceTimersByTimeAsync(delay))
      page.render(loadedAt(id, 2, 'Old'))
    }
    expect(router.refresh).toHaveBeenCalledTimes(STALE_COPY_READ_DELAYS_MS.length)
    expect(titles()).toEqual([`${id}:Old`, `${id}:Old`])
    expect(page.record.get(id)).toEqual({ revision: 2, unsettled: false })
  })

  test('the newer copy comes only in answer to the third read: it is shown', async () => {
    vi.useFakeTimers()
    const id = '01JFROUTE00000000000000023'
    const page = await hydrateStored(loadedAt(id, 2, 'Old'))
    const [first, second, third] = STALE_COPY_READ_DELAYS_MS
    for (const delay of [first, second]) {
      await act(() => vi.advanceTimersByTimeAsync(delay))
      page.render(loadedAt(id, 2, 'Old'))
    }
    await act(() => vi.advanceTimersByTimeAsync(third))
    expect(router.refresh).toHaveBeenCalledTimes(3)
    // The third read is out: nothing is drawn until it is answered.
    expect(titles()).toEqual([])

    await act(() => vi.advanceTimersByTimeAsync(40))
    page.render(loadedAt(id, 3, 'New'))
    expect(titles()).toEqual([`${id}:New`, `${id}:New`])
    expect(page.record.get(id)).toEqual({ revision: 3, unsettled: false })
    expect(router.refresh).toHaveBeenCalledTimes(3)
  })

  test('no answer to the third read: the copy the page has is loaded at the bound', async () => {
    vi.useFakeTimers()
    const id = '01JFROUTE00000000000000024'
    const page = await hydrateStored(loadedAt(id, 2, 'Old'))
    const [first, second, third] = STALE_COPY_READ_DELAYS_MS
    for (const delay of [first, second]) {
      await act(() => vi.advanceTimersByTimeAsync(delay))
      page.render(loadedAt(id, 2, 'Old'))
    }
    await act(() => vi.advanceTimersByTimeAsync(third))
    await act(() => vi.advanceTimersByTimeAsync(STALE_COPY_ANSWER_WAIT_MS - 1))
    expect(titles()).toEqual([])

    await act(() => vi.advanceTimersByTimeAsync(1))
    expect(titles()).toEqual([`${id}:Old`, `${id}:Old`])
    expect(page.record.get(id)).toEqual({ revision: 2, unsettled: false })
    expect(router.refresh).toHaveBeenCalledTimes(3)
  })

  /** Waits out the three reads with the copy at `revision`; the bound passes and it is loaded. */
  async function waitOut(
    page: { render: (next: LoadedDraft) => void },
    id: string,
    revision: number,
  ) {
    const [first, second, third] = STALE_COPY_READ_DELAYS_MS
    for (const delay of [first, second]) {
      await act(() => vi.advanceTimersByTimeAsync(delay))
      page.render(loadedAt(id, revision, 'Old'))
    }
    await act(() => vi.advanceTimersByTimeAsync(third))
    await act(() => vi.advanceTimersByTimeAsync(STALE_COPY_ANSWER_WAIT_MS))
    expect(titles()).toEqual([`${id}:Old`, `${id}:Old`])
  }

  /** Types into the draft and lets its save go out: the call, unanswered. */
  async function typeAndSend(id: string, title: string) {
    const fake = createFakeSaving()
    heldStore().enableSaving({ ...fake.saving, record: getSavedRevisions() })
    act(() => {
      heldStore().get(id)?.updateDraft({ title })
    })
    await act(() => vi.advanceTimersByTimeAsync(SAVE_DELAY_MS))
    const call = fake.calls[0]
    if (!call) throw new Error('The save was not sent')
    return { call, fake }
  }

  test("loaded on the third read's answer: from then on the record is the save queue's", async () => {
    vi.useFakeTimers()
    const id = '01JFROUTE00000000000000025'
    const page = await hydrateStored(loadedAt(id, 2, 'Old'))
    const [first, second, third] = STALE_COPY_READ_DELAYS_MS
    for (const delay of [first, second]) {
      await act(() => vi.advanceTimersByTimeAsync(delay))
      page.render(loadedAt(id, 2, 'Old'))
    }
    await act(() => vi.advanceTimersByTimeAsync(third))
    page.render(loadedAt(id, 3, 'New'))
    expect(page.record.get(id)).toEqual({ revision: 3, unsettled: false })

    const { call, fake } = await typeAndSend(id, 'New, typed')
    expect(page.record.get(id)).toEqual({ revision: 3, unsettled: true })
    await act(() => call.answer(fake.applied(call.request)))
    expect(page.record.get(id)).toEqual({ revision: 4, unsettled: false })
    expect(titles()).toEqual([`${id}:New, typed`, `${id}:New, typed`])
    expect(router.refresh).toHaveBeenCalledTimes(3)
  })

  test("loaded at the bound: from then on the record is the save queue's", async () => {
    vi.useFakeTimers()
    const id = '01JFROUTE00000000000000026'
    const page = await hydrateStored(loadedAt(id, 2, 'Old'))
    await waitOut(page, id, 2)
    expect(page.record.get(id)).toEqual({ revision: 2, unsettled: false })

    const { call, fake } = await typeAndSend(id, 'Old, typed')
    expect(page.record.get(id)).toEqual({ revision: 2, unsettled: true })
    await act(() => call.answer(fake.applied(call.request)))
    expect(page.record.get(id)).toEqual({ revision: 3, unsettled: false })
    expect(titles()).toEqual([`${id}:Old, typed`, `${id}:Old, typed`])
    expect(router.refresh).toHaveBeenCalledTimes(3)
  })

  test('a reload of such a page while its save is out waits for the copy that holds the save', async () => {
    vi.useFakeTimers()
    const id = '01JFROUTE00000000000000027'
    const first = await hydrateStored(loadedAt(id, 2, 'Old'))
    await waitOut(first, id, 2)
    await typeAndSend(id, 'Typed')
    first.end()
    vi.mocked(router.refresh).mockClear()

    // The save has not landed: the server's copy is still at 2.
    const second = await hydrateStored(loadedAt(id, 2, 'Old'), { record: 'as-it-is' })
    expect(titles()).toEqual([])
    await act(() => vi.advanceTimersByTimeAsync(STALE_COPY_READ_DELAYS_MS[0]))
    expect(router.refresh).toHaveBeenCalledOnce()

    second.render(loadedAt(id, 3, 'Typed'))
    expect(titles()).toEqual([`${id}:Typed`, `${id}:Typed`])
    expect(second.record.get(id)).toEqual({ revision: 3, unsettled: false })
  })
})

describe('a stored draft, the page scope rendered after another scope', () => {
  test('the newer copy settles the record', async () => {
    vi.useFakeTimers()
    const id = '01JFROUTE00000000000000022'
    const record = getSavedRevisions()
    record.settle(id, 0)
    record.markUnsettled(id)
    const tree = (loaded: LoadedDraft) => (
      <TextEditorProvider>
        <DraftRouteScope draftId={id} loaded={loaded}>
          <DraftProbe />
        </DraftRouteScope>
        <DraftRouteScope draftId={id} loaded={loaded} page>
          <DraftProbe />
        </DraftRouteScope>
      </TextEditorProvider>
    )
    const view = render(tree(loadedAt(id, 0, '')))
    expect(screen.queryAllByTestId('draft')).toHaveLength(0)
    await act(() => vi.advanceTimersByTimeAsync(STALE_COPY_READ_DELAYS_MS[0]))

    view.rerender(tree(loadedAt(id, 1, 'First')))
    expect(screen.getAllByTestId('draft').map((node) => node.textContent)).toEqual([
      `${id}:First`,
      `${id}:First`,
    ])
    expect(record.get(id)).toEqual({ revision: 1, unsettled: false })
  })
})

describe('the window outside the create routes (Back, the leave prompt open)', () => {
  test('a saved new draft stays on screen: no start-over, no re-address, no router call', async () => {
    vi.useFakeTimers()
    window.history.replaceState(null, '', '/create')
    setNavigation({ pathname: '/create' })
    const view = renderScope({ draftId: null, page: true })
    await saveNewDraft('Behind the prompt')
    const session = heldStore().get(null)
    const generation = heldStore().getNewDraftGeneration()
    // The window is on the previous entry; the router still says /create.
    window.history.replaceState(null, '', '/')

    view.rerenderWith({ draftId: null, page: true })
    await act(() => vi.advanceTimersByTimeAsync(0))

    expect(heldStore().getNewDraftGeneration()).toBe(generation)
    expect(heldStore().get(null)).toBe(session)
    expect(screen.getByTestId('draft').textContent).toBe(`${SAVED}:Behind the prompt`)
    expect(window.location.pathname).toBe('/')
    expect(router.replace).not.toHaveBeenCalled()
  })
})

describe('a push into the create routes (the router ahead of the window for one commit)', () => {
  /** Next's history effect: an insertion effect that moves the window after the route rendered. */
  function NextHistoryEffect({ to }: { to: string }) {
    useInsertionEffect(() => {
      if (window.location.pathname !== to) window.history.pushState(null, '', to)
    })
    return null
  }

  function tree(page: string, to: string) {
    return (
      <TextEditorProvider>
        <StoreProbe />
        <DraftRouteScope key={page} draftId={null} page>
          <DraftProbe />
        </DraftRouteScope>
        <NextHistoryEffect to={to} />
      </TextEditorProvider>
    )
  }

  test('the "+" from Home: the editor is drawn and stays', async () => {
    window.history.replaceState(null, '', '/')
    // The router moves first; the window is still on Home during the render.
    setNavigation({ pathname: '/create' })
    render(tree('create', '/create'))
    await act(() => Promise.resolve())

    expect(window.location.pathname).toBe('/create')
    expect(screen.getByTestId('draft').textContent).toBe('new:')
    expect(router.replace).not.toHaveBeenCalled()
  })

  test('the "+" from a saved new draft\'s address: it still starts over', async () => {
    vi.useFakeTimers()
    window.history.replaceState(null, '', `/create/${SAVED}`)
    setNavigation({ pathname: `/create/${SAVED}` })
    const view = render(tree('draft', `/create/${SAVED}`))
    await saveNewDraft('Saved one')
    const saved = heldStore().get(null)

    // The "+": a new page of the routes, the router ahead of the window.
    setNavigation({ pathname: '/create' })
    view.rerender(tree('create', '/create'))
    await act(() => vi.advanceTimersByTimeAsync(0))

    expect(window.location.pathname).toBe('/create')
    expect(screen.getByTestId('draft').textContent).toBe('new:')
    expect(heldStore().get(null)).not.toBe(saved)
    expect(heldStore().get(SAVED)).toBe(saved)
  })
})
