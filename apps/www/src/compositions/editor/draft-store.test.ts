import { describe, expect, test, vi } from 'vitest'

import {
  type Draft,
  type DraftCopy,
  DraftStore,
  type SessionImagesFactory,
  draftEditorId,
  draftsEqual,
  initialDraft,
  sameRef,
} from './draft-store'

const ID = '01JF0000000000000000000000'

function copy(draft: Partial<Draft>, revision: number): DraftCopy {
  return {
    draft: { ...initialDraft, ...draft },
    revision,
    stored: { coverAssetId: null, media: [] },
    bodyIssue: null,
  }
}

/** A session a scope has shown and left: committed, with no scope mounted. */
function leftSession(store: DraftStore, first: DraftCopy) {
  const session = store.open(ID, first)
  session.mountScope()()
  return session
}

describe('DraftStore.open', () => {
  test('with no session for the id, creates one from the copy; then returns that one', () => {
    const store = new DraftStore()
    const server = copy({ title: 'Saved' }, 3)

    const session = store.open(ID, server)

    expect(session.getSnapshot()).toMatchObject({
      draftId: ID,
      revision: 3,
      draft: { title: 'Saved' },
      savedDraft: { title: 'Saved' },
      mode: 'edit',
    })
    expect(store.open(ID)).toBe(session)
    expect(store.open(ID, server)).toBe(session)
  })

  test('with no copy, the session is the empty draft at revision 0, never saved', () => {
    const session = new DraftStore().open(null)

    expect(session.getSnapshot()).toMatchObject({
      draftId: null,
      revision: 0,
      draft: initialDraft,
      savedDraft: null,
    })
  })

  test('an uncommitted session loads a newer copy in place, and keeps its own on the same revision', () => {
    const store = new DraftStore()
    const session = store.open(ID, copy({ title: 'First' }, 2))
    const listener = vi.fn()
    session.subscribe(listener)
    const before = session.getSnapshot()

    // A second scope deserialized the same copy: the same draft, so the same snapshot object.
    expect(store.open(ID, copy({ title: 'First' }, 2))).toBe(session)
    expect(session.getSnapshot()).toBe(before)

    expect(store.open(ID, copy({ title: 'Newer' }, 3))).toBe(session)
    expect(session.getSnapshot()).toMatchObject({ revision: 3, draft: { title: 'Newer' } })
    expect(session.draftRef.current.title).toBe('Newer')

    store.open(ID, copy({ title: 'Older' }, 1))
    expect(session.getSnapshot().draft.title).toBe('Newer')
    expect(listener).not.toHaveBeenCalled()
  })

  test('a left session with no unsaved change loads a newer copy', () => {
    const store = new DraftStore()
    const session = leftSession(store, copy({ title: 'First' }, 2))

    expect(store.open(ID, copy({ title: 'Newer' }, 3))).toBe(session)
    expect(session.getSnapshot()).toMatchObject({ revision: 3, draft: { title: 'Newer' } })
  })

  test('unsaved changes keep the session', () => {
    const store = new DraftStore()
    const session = leftSession(store, copy({ title: 'First' }, 2))
    session.updateDraft({ title: 'Typed' })

    store.open(ID, copy({ title: 'Newer' }, 3))

    expect(session.getSnapshot()).toMatchObject({ revision: 2, draft: { title: 'Typed' } })
  })

  test('a mounted session keeps its copy', () => {
    const store = new DraftStore()
    const session = store.open(ID, copy({ title: 'First' }, 2))
    session.mountScope()

    store.open(ID, copy({ title: 'Newer' }, 3))

    expect(session.getSnapshot()).toMatchObject({ revision: 2, draft: { title: 'First' } })
  })

  test('an equal or lower revision changes nothing', () => {
    const store = new DraftStore()
    const session = leftSession(store, copy({ title: 'First' }, 2))
    const before = session.getSnapshot()

    store.open(ID, copy({ title: 'Equal' }, 2))
    store.open(ID, copy({ title: 'Lower' }, 1))

    expect(session.getSnapshot()).toBe(before)
  })

  test('two stores never share a session', () => {
    const first = new DraftStore()
    const second = new DraftStore()

    first.open(null).updateDraft({ title: 'In the first' })

    expect(second.open(null).getSnapshot().draft.title).toBe('')
    expect(second.open(null)).not.toBe(first.open(null))
  })
})

describe('DraftSession', () => {
  test('a write reaches draftRef at once and notifies the readers', () => {
    const session = new DraftStore().open(null)
    const listener = vi.fn()
    const unsubscribe = session.subscribe(listener)

    session.updateDraft({ title: 'One' })
    session.setContent('body')

    expect(session.draftRef.current).toMatchObject({ title: 'One', body: 'body' })
    expect(session.getSnapshot().draft).toBe(session.draftRef.current)
    expect(listener).toHaveBeenCalledTimes(2)

    unsubscribe()
    session.toggleMode()
    expect(listener).toHaveBeenCalledTimes(2)
    expect(session.getSnapshot().mode).toBe('preview')
  })

  test('unsaved changes are the saved fields only: the cover and the gallery wait for #76', () => {
    const session = new DraftStore().open(ID, copy({ tags: ['a'] }, 2))

    session.updateDraft({
      cover: { uploadId: 'up-cover', replaces: null },
      media: [{ uploadId: 'up-one' }],
    })
    expect(session.hasUnsavedChanges).toBe(false)

    session.updateDraft({ tags: ['a', 'b'] })
    expect(session.getSnapshot().savedDraft?.tags).toEqual(['a'])
    expect(session.hasUnsavedChanges).toBe(true)
  })

  test('counts mounted scopes, and is committed once any has mounted', () => {
    const session = new DraftStore().open(ID)
    expect(session.committed).toBe(false)

    const unmountPage = session.mountScope()
    const unmountSidebar = session.mountScope()
    expect(session.mountedScopes).toBe(2)

    unmountPage()
    unmountSidebar()
    expect(session.mountedScopes).toBe(0)
    expect(session.committed).toBe(true)
  })
})

test('draftEditorId names the editor after the scope key', () => {
  expect(draftEditorId('article', ID)).toBe(`article:${ID}`)
  expect(draftEditorId('post', null)).toBe('post:new')
})

test('a lazy copy is read only when the store uses it', () => {
  const store = new DraftStore()
  const first = vi.fn(() => copy({ title: 'First' }, 2))
  const same = vi.fn(() => copy({ title: 'First' }, 2))

  store.open(ID, { revision: 2, read: first })
  store.open(ID, { revision: 2, read: same })

  expect(first).toHaveBeenCalledOnce()
  expect(same).not.toHaveBeenCalled()
  expect(store.open(ID).getSnapshot().draft.title).toBe('First')
})

const REF = { assetId: 'A' }

const storeWithImages = (images: SessionImagesFactory) => new DraftStore({ images })

describe("a session's images", () => {
  function fakeImages() {
    return {
      add: vi.fn(),
      resolve: vi.fn(),
      savedRef: vi.fn(),
      dropsOnPaste: vi.fn(),
      retry: vi.fn(),
      cancel: vi.fn(),
      imageLoaded: vi.fn(),
      setListing: vi.fn(),
      subscribe: vi.fn(),
      version: vi.fn(),
      dispose: vi.fn(),
    }
  }

  test('are built on first use, with the listing of the copy, once', () => {
    const built: unknown[] = []
    const store = storeWithImages(({ listing }) => {
      built.push(listing)
      return fakeImages()
    })
    const listing = { images: [], complete: false }
    const session = store.open(ID, { ...copy({}, 2), images: listing })

    // One object for the session's life; what is behind it is built when it is first used.
    const images = session.images
    expect(session.images).toBe(images)
    expect(built).toHaveLength(0)
    images?.resolve(REF)
    images?.resolve(REF)
    expect(built).toEqual([listing])
  })

  test('a new draft holds no stored image; a copy without a listing knows none', () => {
    const listings: unknown[] = []
    const store = storeWithImages(({ listing }) => {
      listings.push(listing)
      return fakeImages()
    })
    store.open(null).images?.resolve(REF)
    store.open(ID, copy({}, 1)).images?.resolve(REF)
    expect(listings).toEqual([{ images: [], complete: true }, null])
  })

  test('an upload that becomes ready counts as a change of the body', () => {
    let ready: () => void = () => undefined
    const store = storeWithImages(({ onBodyChanged }) => {
      ready = onBodyChanged
      return fakeImages()
    })
    const session = store.open(ID, copy({}, 1))
    session.images?.resolve(REF)
    const listener = vi.fn()
    session.subscribe(listener)

    ready()

    expect(session.getSnapshot().readyImages).toBe(1)
    expect(listener).toHaveBeenCalledTimes(1)
  })

  test("the store ends every session's uploads, and a later use builds new ones", () => {
    const made: ReturnType<typeof fakeImages>[] = []
    const store = storeWithImages(() => {
      const images = fakeImages()
      made.push(images)
      return images
    })
    const session = store.open(ID, copy({}, 1))
    const images = session.images
    images?.resolve(REF)
    const heard = vi.fn()
    images?.subscribe(heard)

    store.dispose()

    expect(made[0]?.dispose).toHaveBeenCalledTimes(1)
    // A surface that kept the object is told, and its next use reaches new images.
    expect(heard).toHaveBeenCalledTimes(1)
    expect(session.images).toBe(images)
    images?.resolve(REF)
    expect(made).toHaveLength(2)
  })

  test('a newer copy loaded in place hands its listing to the images', () => {
    const images = fakeImages()
    const store = storeWithImages(() => images)
    const session = leftSession(store, copy({}, 1))
    session.images?.resolve(REF)
    const listing = { images: [], complete: true }

    store.open(ID, { ...copy({}, 2), images: listing })

    expect(images.setListing).toHaveBeenCalledWith(listing)
  })

  test('without a factory a session has no images', () => {
    expect(new DraftStore().open(ID).images).toBeNull()
  })
})

describe('the cover and the gallery compare by reference', () => {
  test('the same ids are equal; an asset and an upload never are', () => {
    const store = new DraftStore()
    const session = store.open(ID, copy({ cover: { assetId: 'A' }, media: [{ assetId: 'M' }] }, 1))
    // The cover and the gallery are not saved fields until part B of #76: compared as drafts here.
    const unchanged = () => {
      const { draft, savedDraft } = session.getSnapshot()
      return savedDraft !== null && draftsEqual(draft, savedDraft)
    }
    expect(unchanged()).toBe(true)

    session.updateDraft({ cover: { assetId: 'A' }, media: [{ assetId: 'M' }] })
    expect(unchanged()).toBe(true)

    session.updateDraft({ cover: { uploadId: 'A', replaces: null } })
    expect(unchanged()).toBe(false)
  })
})

test('image references are equal only when they name the same asset or upload', () => {
  expect(sameRef({ assetId: 'A' }, { assetId: 'A' })).toBe(true)
  expect(sameRef({ assetId: 'A' }, { assetId: 'B' })).toBe(false)
  expect(sameRef({ uploadId: 'u1' }, { uploadId: 'u2' })).toBe(false)
  expect(sameRef({ assetId: 'A' }, { uploadId: 'A' })).toBe(false)
  expect(sameRef(null, null)).toBe(true)
  expect(sameRef({ assetId: 'A' }, null)).toBe(false)

  const draft = initialDraft
  expect(
    draftsEqual({ ...draft, cover: { assetId: 'A' } }, { ...draft, cover: { assetId: 'B' } }),
  ).toBe(false)
  expect(
    draftsEqual({ ...draft, media: [{ assetId: 'A' }] }, { ...draft, media: [{ assetId: 'B' }] }),
  ).toBe(false)
  expect(
    draftsEqual({ ...draft, media: [{ assetId: 'A' }] }, { ...draft, media: [{ assetId: 'A' }] }),
  ).toBe(true)
})
