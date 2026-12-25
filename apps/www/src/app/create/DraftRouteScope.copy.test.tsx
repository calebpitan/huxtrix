import { useEffect } from 'react'

import { act, render, screen } from '@testing-library/react'

import { IDBFactory, IDBKeyRange } from 'fake-indexeddb'
import { type Root, hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import {
  TextEditorProvider,
  useDraftReadOnly,
  useTextEditor,
} from '@/compositions/editor/TextEditorProvider'
import { type CopyBackend, createDraftCopies } from '@/compositions/editor/draft-copies'
import { COPY_WRITE_INTERVAL_MS } from '@/compositions/editor/draft-copy-writer'
import type { SaveRequest } from '@/compositions/editor/draft-save-queue'
import { COPY_READ_BOUND_MS } from '@/compositions/editor/draft-store'
import type { LoadedDraft } from '@/compositions/editor/loaded-draft'

import { copyWrite, fieldsWith, paragraphJson, rawCopies } from '../../../test/draft-copies'
import { createFakeSaving } from '../../../test/draft-saving'
import { createStoreProbe } from '../../../test/editor'
import { router, setNavigation } from '../../../test/next-navigation'
import { DraftRouteScope } from './DraftRouteScope'

const { StoreProbe, heldStore } = createStoreProbe()

vi.mock('next/navigation', async () =>
  (await import('../../../test/next-navigation')).mockNextNavigation(),
)

const USER = 'user-a'
/** A draft id of its own per test: the tab's revision record outlives a test. */
let STORED = ''
let drafts = 0

let backend: CopyBackend

// IndexedDB (fake-indexeddb) runs on `setImmediate`, which stays real.
beforeEach(() => {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
  })
  const factory = new IDBFactory()
  vi.stubGlobal('indexedDB', factory)
  vi.stubGlobal('IDBKeyRange', IDBKeyRange)
  backend = { factory, keyRange: IDBKeyRange }
  mounts = 0
  typed = 0
  drafts += 1
  STORED = `01JFR0WS${String(drafts).padStart(18, '0')}`
  setNavigation({ pathname: `/create/${STORED}` })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
  window.history.replaceState(null, '', '/')
})

/** Lets IndexedDB's transactions, and what React does with their answers, run to their end. */
async function drain() {
  await act(async () => {
    for (let turn = 0; turn < 30; turn++) {
      await new Promise<void>((resolve) => {
        setImmediate(resolve)
      })
    }
  })
}

/** How many times a scope's children mounted, since the test began. */
let mounts = 0
/** How many times "Type more" was pressed, since the test began. */
let typed = 0

function DraftProbe() {
  const { draft, draftId, updateDraft } = useTextEditor()
  const readOnly = useDraftReadOnly()
  useEffect(() => {
    mounts += 1
  }, [])
  const handleType = () => {
    updateDraft({ title: 'Typed' })
  }
  const handleTypeMore = () => {
    typed += 1
    updateDraft({ title: `More ${String(typed)}` })
  }
  return (
    <>
      <output data-testid="draft">{`${draftId ?? 'new'}:${draft.title}`}</output>
      <output data-testid="read-only">{String(readOnly)}</output>
      <button type="button" onClick={handleType}>
        Type
      </button>
      <button type="button" onClick={handleTypeMore}>
        Type more
      </button>
    </>
  )
}

function readOnly(): boolean {
  return screen.getByTestId('read-only').textContent === 'true'
}

function type() {
  act(() => {
    screen.getByRole('button', { name: 'Type' }).click()
  })
}

function typeMore() {
  act(() => {
    screen.getByRole('button', { name: 'Type more' }).click()
  })
}

/** Runs the fake clock on, and what IndexedDB and React do meanwhile. */
async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
  await drain()
}

async function storedTitles(): Promise<unknown[]> {
  return ((await rawCopies(backend)) as { fields?: { title?: unknown } }[]).map(
    (value) => value.fields?.title,
  )
}

function renderScope(props: { loaded?: LoadedDraft; userId?: string }) {
  const userId = props.userId ?? USER
  return render(
    <TextEditorProvider key={userId} userId={userId}>
      <StoreProbe />
      <DraftRouteScope draftId={STORED} loaded={props.loaded} page>
        <DraftProbe />
      </DraftRouteScope>
    </TextEditorProvider>,
  )
}

function loadedAt(revision: number, title = 'On the server'): LoadedDraft {
  return {
    id: STORED,
    revision,
    type: 'article',
    title,
    subtitle: '',
    body: [{ type: 'p', children: [{ text: 'Server text' }] }],
    bodyFormat: 1,
    spaceId: null,
    tags: [],
    visibility: 'everyone',
    rewardsEnabled: true,
    coverAssetId: null,
    media: [],
    images: null,
  }
}

async function storeCopy(partial: Parameters<typeof copyWrite>[1] = {}) {
  await createDraftCopies({ backend, userId: USER }).write(
    copyWrite(STORED, { fields: fieldsWith({ title: 'From the copy' }), ...partial }),
  )
}

function drawn(): string | null {
  return screen.queryByTestId('draft')?.textContent ?? null
}

/** Turns saving on, as the layout's `DraftAutosave` does after the scopes' effects. */
function enableSaving() {
  const fake = createFakeSaving()
  act(() => {
    heldStore().enableSaving(fake.saving)
  })
  return fake
}

function sentRequest(fake: ReturnType<typeof createFakeSaving>, index = 0): SaveRequest {
  const call = fake.calls[index]
  if (!call) throw new Error(`request ${String(index)} was not sent`)
  return call.request
}

describe('the browser holds no copy (row 1)', () => {
  test('an in-app open: the server copy is drawn at once, read-only until the read answers; the children mount once', async () => {
    renderScope({ loaded: loadedAt(3) })
    expect(drawn()).toBe(`${STORED}:On the server`)
    expect(readOnly()).toBe(true)
    type()
    expect(drawn()).toBe(`${STORED}:On the server`)

    await drain()
    expect(readOnly()).toBe(false)
    expect(mounts).toBe(1)
    type()
    expect(drawn()).toBe(`${STORED}:Typed`)
  })

  test('a full load: hydrated with the server copy, read-only until the read answers; the children mount once', async () => {
    const view = (
      <TextEditorProvider key={USER} userId={USER}>
        <StoreProbe />
        <DraftRouteScope draftId={STORED} loaded={loadedAt(3)} page>
          <DraftProbe />
        </DraftRouteScope>
      </TextEditorProvider>
    )
    // The server has no IndexedDB.
    vi.stubGlobal('indexedDB', undefined)
    const container = document.createElement('div')
    container.innerHTML = renderToString(view)
    document.body.append(container)
    vi.stubGlobal('indexedDB', backend.factory)
    let root: Root | undefined
    act(() => {
      root = hydrateRoot(container, view)
    })
    expect(readOnly()).toBe(true)
    type()
    expect(drawn()).toBe(`${STORED}:On the server`)
    await drain()
    expect(readOnly()).toBe(false)
    expect(mounts).toBe(1)
    act(() => {
      root?.unmount()
    })
    container.remove()
  })

  test('a read that never answers: editable once the bound passes, the children mounted once', async () => {
    class Hanging extends IDBFactory {
      override open(name: string): IDBOpenDBRequest {
        // A request whose events never fire, as a store that does not answer.
        void name
        return {} as IDBOpenDBRequest
      }
    }
    vi.stubGlobal('indexedDB', new Hanging())
    renderScope({ loaded: loadedAt(3) })
    expect(readOnly()).toBe(true)
    await act(() => vi.advanceTimersByTimeAsync(COPY_READ_BOUND_MS))
    expect(readOnly()).toBe(false)
    expect(drawn()).toBe(`${STORED}:On the server`)
    expect(mounts).toBe(1)
  })

  test("another account's copy is never shown", async () => {
    await storeCopy()
    renderScope({ loaded: loadedAt(3), userId: 'user-b' })
    await drain()
    expect(drawn()).toBe(`${STORED}:On the server`)
    expect(await rawCopies(backend)).toHaveLength(1)
  })
})

describe('the browser holds a copy', () => {
  test('row 2, on the revision the server holds: restored, then saved on that revision', async () => {
    await storeCopy({ baseRevision: 3 })
    renderScope({ loaded: loadedAt(3) })
    // The server copy, read-only, until the copy is swapped in.
    expect(drawn()).toBe(`${STORED}:On the server`)
    expect(readOnly()).toBe(true)
    await drain()
    expect(readOnly()).toBe(false)
    expect(drawn()).toBe(`${STORED}:From the copy`)

    const fake = enableSaving()
    await drain()
    expect(sentRequest(fake)).toMatchObject({
      id: STORED,
      baseRevision: 3,
      changes: {
        title: 'From the copy',
        body: JSON.parse(paragraphJson('Copied text')) as unknown,
      },
    })
  })

  test('row 3, with a request the earlier page sent: that request goes again, its save id kept', async () => {
    const pending: SaveRequest = {
      id: STORED,
      baseRevision: 3,
      saveId: '01JFDEADPAGE00000000000001',
      changes: { title: 'From the copy' },
    }
    await storeCopy({ baseRevision: 3, pending })
    renderScope({ loaded: loadedAt(3) })
    await drain()
    const fake = enableSaving()
    await drain()
    expect(sentRequest(fake)).toEqual(pending)
  })

  test('row 4, that request had landed: answered as saved, and no conflict', async () => {
    const pending: SaveRequest = {
      id: STORED,
      baseRevision: 3,
      saveId: '01JFDEADPAGE00000000000001',
      changes: {
        title: 'From the copy',
        body: [{ type: 'p', children: [{ text: 'Copied text' }] }],
      },
    }
    await storeCopy({ baseRevision: 3, pending })
    // The server holds what that request wrote, at the next revision.
    renderScope({ loaded: { ...loadedAt(4, 'From the copy') } })
    await drain()
    const fake = enableSaving()
    await drain()
    const call = fake.calls[0]
    if (!call) throw new Error('nothing was sent')
    expect(call.request.saveId).toBe('01JFDEADPAGE00000000000001')
    // The server applies a save id once: a repeat is answered as saved, at its revision.
    await act(() => call.answer(fake.applied(call.request)))
    await drain()

    const save = heldStore().get(STORED)?.getSnapshot().save
    expect(save?.phase).not.toBe('stopped')
    expect(fake.calls.every((each) => each.request.baseRevision !== 3 || each === call)).toBe(true)
  })

  test('row 5, the server moved on since: the save stops on a conflict', async () => {
    await storeCopy({ baseRevision: 3 })
    renderScope({ loaded: loadedAt(6, 'Written elsewhere') })
    await drain()
    expect(drawn()).toBe(`${STORED}:From the copy`)
    const fake = enableSaving()
    await drain()
    const call = fake.calls[0]
    if (!call) throw new Error('nothing was sent')
    expect(call.request.baseRevision).toBe(3)
    await act(() => call.answer({ kind: 'refused', reason: 'conflict', conflict: { revision: 6 } }))
    expect(heldStore().get(STORED)?.getSnapshot().save).toMatchObject({
      phase: 'stopped',
      reason: 'conflict',
    })
  })

  test('row 6, holding what the server holds: removed, the server copy drawn, nothing sent', async () => {
    await storeCopy({
      baseRevision: 3,
      fields: fieldsWith({ title: 'On the server' }),
      bodyJson: paragraphJson('Server text'),
    })
    renderScope({ loaded: loadedAt(3) })
    await drain()
    expect(drawn()).toBe(`${STORED}:On the server`)
    expect(await rawCopies(backend)).toEqual([])
    const fake = enableSaving()
    await drain()
    expect(fake.calls).toHaveLength(0)
  })

  test('row 7, of a draft never stored (base 0), the server holding no row: restored as that draft', async () => {
    await storeCopy({ baseRevision: 0 })
    renderScope({ loaded: undefined })
    await drain()
    expect(drawn()).toBe(`${STORED}:From the copy`)
    const fake = enableSaving()
    await drain()
    expect(sentRequest(fake)).toMatchObject({ id: STORED, baseRevision: 0 })
  })

  test('row 8, of a stored draft the server no longer holds (deleted elsewhere): removed', async () => {
    await storeCopy({ baseRevision: 2 })
    renderScope({ loaded: undefined })
    await drain()
    expect(drawn()).toBe(`${STORED}:`)
    expect(await rawCopies(backend)).toEqual([])
  })

  test('row 11, a session holding changes of its own: drawn at once, the copy left as it is', async () => {
    await storeCopy({ baseRevision: 3 })
    const before = await rawCopies(backend)
    const view = render(
      <TextEditorProvider key={USER} userId={USER}>
        <StoreProbe />
      </TextEditorProvider>,
    )
    act(() => {
      heldStore()
        .open(STORED, {
          revision: 3,
          read: () => ({
            draft: { ...heldStore().open(null).getSnapshot().draft, title: 'On the server' },
            revision: 3,
            stored: { coverAssetId: null, media: [] },
            bodyIssue: null,
          }),
        })
        .updateDraft({ title: 'Typed here' })
    })
    view.rerender(
      <TextEditorProvider key={USER} userId={USER}>
        <StoreProbe />
        <DraftRouteScope draftId={STORED} loaded={loadedAt(3)} page>
          <DraftProbe />
        </DraftRouteScope>
      </TextEditorProvider>,
    )
    expect(drawn()).toBe(`${STORED}:Typed here`)
    await drain()
    expect(drawn()).toBe(`${STORED}:Typed here`)
    expect(await rawCopies(backend)).toEqual(before)
    expect(heldStore().recoveryGateOf(STORED)).toBe('blocked')
  })
})

describe('the store and its copies belong to one account', () => {
  test('another account in the same place gets its own store, which reads none of the first’s copies', async () => {
    const view = (userId: string) => (
      <TextEditorProvider key={userId} userId={userId}>
        <StoreProbe />
      </TextEditorProvider>
    )
    const { rerender } = render(view(USER))
    const first = heldStore()
    await act(async () => {
      await first.copies?.write(copyWrite(STORED))
    })

    rerender(view('user-b'))
    const second = heldStore()
    expect(second).not.toBe(first)
    let read: unknown
    await act(async () => {
      read = await second.copies?.read(STORED)
    })
    expect(read).toEqual({ kind: 'none' })
  })
})

describe('the new draft at its own address before its first save is answered (Q3)', () => {
  test('its scope shows it, and the server is not asked', async () => {
    setNavigation({ pathname: '/create' })
    const view = () => (
      <TextEditorProvider key={USER} userId={USER}>
        <StoreProbe />
        <DraftRouteScope draftId={null} page>
          <DraftProbe />
        </DraftRouteScope>
      </TextEditorProvider>
    )
    const { rerender } = render(view())
    enableSaving()
    act(() => {
      heldStore().open(null).updateDraft({ title: 'Never saved' })
    })
    const minted = heldStore().get(null)?.saveQueue?.id
    if (!minted) throw new Error('no id was minted')
    const shown = screen.getByTestId('draft')

    // Its first copy moved the address; the route still renders the new draft's scope.
    window.history.replaceState(null, '', `/create/${minted}`)
    setNavigation({ pathname: `/create/${minted}` })
    rerender(view())
    await drain()
    expect(screen.getByTestId('draft')).toBe(shown)
    expect(shown.textContent).toBe('new:Never saved')
    expect(router.replace).not.toHaveBeenCalled()
  })
})

describe('a session taken over from the handover (S3), in the app order', () => {
  test('back into the create routes: the scope renders, then saving comes on, and the copy goes on being written', async () => {
    const first = renderScope({ loaded: loadedAt(3) })
    await drain()
    enableSaving()
    type()
    await advance(COPY_WRITE_INTERVAL_MS)
    expect(await storedTitles()).toEqual(['Typed'])
    // The author leaves the create routes with the save not answered: the layout's effect ends.
    act(() => {
      heldStore().disableSaving(60_000)
    })
    first.unmount()

    // Back: the scopes render (the read, the takeover), their effects run, then the layout's.
    renderScope({ loaded: loadedAt(3) })
    expect(drawn()).toBe(`${STORED}:Typed`)
    enableSaving()
    await drain()
    expect(drawn()).toBe(`${STORED}:Typed`)

    typeMore()
    await advance(COPY_WRITE_INTERVAL_MS)
    expect(await storedTitles()).toEqual(['More 1'])
    typeMore()
    act(() => {
      heldStore().writeCopiesNow()
    })
    await drain()
    expect(await storedTitles()).toEqual(['More 2'])
  })
})
