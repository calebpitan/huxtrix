// The recovery copy (#73) and the draft's images (#76): a copy holds what a save writes, the asset
// ids of ready images only, and a restore brings them back as stored references.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import type { ImageListing } from '@/lib/uploads/images'

import { copyWrite, memoryCopyBackend, rawCopies } from '../../../test/draft-copies'
import { bodyOf, createFakeSaving } from '../../../test/draft-saving'
import { controlledTransport, imageFile, storedImage, stubPreviews } from '../../../test/uploads'
import { type CopyBackend, createDraftCopies } from './draft-copies'
import { COPY_WRITE_INTERVAL_MS } from './draft-copy-writer'
import { SAVE_DELAY_MS } from './draft-save-queue'
import { type Draft, type DraftCopy, DraftStore, initialDraft } from './draft-store'
import { sessionImagesFactory } from './session-images'

const USER = 'user-a'
const STORED = '01JFWR1TE00000000000000001'
/** Asset ids as the server mints them */
const COVER = '01JFC0VER00000000000000001'
const NEWER_COVER = '01JFC0VER00000000000000002'
const PICTURE = '01JFP1CTRE0000000000000001'
const GONE = '01JFG0NE000000000000000001'

let previews: ReturnType<typeof stubPreviews>

// IndexedDB (fake-indexeddb) runs on `setImmediate`, which stays real.
beforeEach(() => {
  previews = stubPreviews()
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
  })
})

afterEach(() => {
  vi.useRealTimers()
  previews.restore()
})

async function drain() {
  for (let turn = 0; turn < 30; turn++) {
    await new Promise<void>((resolve) => {
      setImmediate(resolve)
    })
  }
}

async function advance(ms: number) {
  await vi.advanceTimersByTimeAsync(ms)
  await drain()
}

function storeOn(backend: CopyBackend) {
  const uploads = controlledTransport()
  const copies = createDraftCopies({ backend, userId: USER, now: () => Date.now() })
  const store = new DraftStore({ copies, images: sessionImagesFactory(() => uploads.deps()) })
  const fake = createFakeSaving()
  store.enableSaving(fake.saving)
  return { store, uploads, fake }
}

/** The server's draft at `revision`, with `listing` as `asset.listForDraft` answered */
function serverCopy(
  draft: Partial<Draft>,
  revision: number,
  listing: ImageListing | null,
): DraftCopy {
  const stored = {
    coverAssetId: draft.cover && 'assetId' in draft.cover ? draft.cover.assetId : null,
    media: (draft.media ?? []).flatMap((ref) => ('assetId' in ref ? [ref.assetId] : [])),
  }
  return {
    draft: { ...initialDraft, body: bodyOf('Stored text'), ...draft },
    revision,
    stored,
    bodyIssue: null,
    images: listing,
  }
}

const listed = (...ids: string[]): ImageListing => ({
  images: ids.map(storedImage),
  complete: true,
})

/** A copy an earlier page load wrote at `baseRevision`, holding `fields` over a new draft's */
async function writeEarlierCopy(
  backend: CopyBackend,
  baseRevision: number,
  fields: { coverAssetId: string | null; media: string[] },
) {
  const base = copyWrite(STORED)
  await createDraftCopies({ backend, userId: USER }).write({
    ...base,
    baseRevision,
    writer: 'an-earlier-page',
    fields: { ...base.fields, title: 'From the copy', ...fields },
  })
}

/** Restores the copy into the stored draft `server`, as its scope does, and lets it save */
async function restoreInto(store: DraftStore, server: DraftCopy) {
  store.readRecovery(STORED)
  await drain()
  const source = { revision: server.revision, read: () => server }
  const session = store.open(STORED, source)
  expect(store.takeRecovery(STORED, source)).toBe('restored')
  session.startRestore()
  await drain()
  return session
}

describe('what a copy holds of the images', () => {
  test('written while a cover, a gallery picture and a body image upload: their asset ids as a save writes them, and no upload id anywhere', async () => {
    const backend = memoryCopyBackend()
    const { store, fake } = storeOn(backend)
    store.readRecovery(STORED)
    await drain()
    const session = store.open(
      STORED,
      serverCopy(
        { title: 'Stored', cover: { assetId: COVER }, media: [{ assetId: PICTURE }] },
        3,
        listed(COVER, PICTURE),
      ),
    )
    const images = session.images
    if (!images) throw new Error('expected images')

    const cover = images.add(imageFile('cover.jpg'))
    const picture = images.add(imageFile('picture.jpg'))
    const inBody = images.add(imageFile('body.jpg'))
    session.updateDraft({
      title: 'Typed',
      cover: { uploadId: cover, replaces: COVER },
      media: [{ assetId: PICTURE }, { uploadId: picture }],
    })
    session.setContent([
      { type: 'p', children: [{ text: 'Typed words' }] },
      { type: 'img', id: 'node-1', uploadId: inBody, children: [{ text: '' }] },
    ])
    // A save leaves while the uploads go on: the copy holds it as the pending request.
    await advance(SAVE_DELAY_MS)
    expect(fake.calls).toHaveLength(1)
    await advance(COPY_WRITE_INTERVAL_MS)

    const [stored] = (await rawCopies(backend)) as Record<string, unknown>[]
    if (!stored) throw new Error('expected a copy')
    expect(stored.fields).toMatchObject({ title: 'Typed', coverAssetId: COVER, media: [PICTURE] })
    expect(JSON.parse(String(stored.bodyJson))).toEqual([
      { type: 'p', children: [{ text: 'Typed words' }] },
    ])
    expect(stored.pendingJson).not.toBeNull()
    const everything = JSON.stringify(stored)
    for (const uploadId of [cover, picture, inBody]) expect(everything).not.toContain(uploadId)
    expect(everything).not.toContain('blob:')
  })
})

describe('a restore of the images', () => {
  test('the cover and the gallery come back as stored references and are drawn from the listing; the server keeps its stored values', async () => {
    const backend = memoryCopyBackend()
    await writeEarlierCopy(backend, 3, { coverAssetId: NEWER_COVER, media: [PICTURE] })
    const { store, fake } = storeOn(backend)
    const server = serverCopy({ title: 'Stored', cover: { assetId: COVER } }, 3, {
      images: [storedImage(COVER), storedImage(NEWER_COVER), storedImage(PICTURE)],
      complete: true,
    })
    const session = await restoreInto(store, server)

    const { draft, stored } = session.getSnapshot()
    expect(draft.cover).toEqual({ assetId: NEWER_COVER })
    expect(draft.media).toEqual([{ assetId: PICTURE }])
    // `stored` stays the server's, so what the save sends is what differs from it.
    expect(stored).toEqual({ coverAssetId: COVER, media: [] })
    const images = session.images
    if (!images) throw new Error('expected images')
    expect(images.resolve({ assetId: NEWER_COVER })).toMatchObject({
      phase: 'stored',
      src: storedImage(NEWER_COVER).url,
    })
    expect(images.resolve({ assetId: PICTURE })).toMatchObject({ phase: 'stored' })

    await advance(SAVE_DELAY_MS)
    expect(fake.calls[0]?.request).toMatchObject({
      baseRevision: 3,
      changes: { coverAssetId: NEWER_COVER, media: [PICTURE] },
    })
  })

  test('an id the complete listing lacks is left out: no cover, no picture, and the save does not name it', async () => {
    const backend = memoryCopyBackend()
    await writeEarlierCopy(backend, 3, { coverAssetId: GONE, media: [GONE, PICTURE] })
    const { store, fake } = storeOn(backend)
    const session = await restoreInto(store, serverCopy({ title: 'Stored' }, 3, listed(PICTURE)))

    const { draft } = session.getSnapshot()
    expect(draft.title).toBe('From the copy')
    expect(draft.cover).toBeNull()
    expect(draft.media).toEqual([{ assetId: PICTURE }])

    await advance(SAVE_DELAY_MS)
    const call = fake.calls[0]
    if (!call) throw new Error('expected the restore to save')
    expect(JSON.stringify(call.request)).not.toContain(GONE)
    await call.answer(fake.applied(call.request))
    await drain()
    expect(session.getSnapshot().save?.phase).toBe('saved')
  })

  test('an id a cut listing does not show is kept: it may be the draft’s, as #76 keeps an unknown one', async () => {
    const backend = memoryCopyBackend()
    await writeEarlierCopy(backend, 3, { coverAssetId: NEWER_COVER, media: [] })
    const { store } = storeOn(backend)
    const session = await restoreInto(
      store,
      serverCopy({ title: 'Stored' }, 3, { images: [], complete: false }),
    )
    expect(session.getSnapshot().draft.cover).toEqual({ assetId: NEWER_COVER })
    expect(session.images?.resolve({ assetId: NEWER_COVER }).phase).toBe('unknown')
  })

  test('a copy at B over a server moved on by another device: the copy’s cover is not saved over the newer one without the conflict', async () => {
    const backend = memoryCopyBackend()
    await writeEarlierCopy(backend, 3, { coverAssetId: COVER, media: [] })
    const { store, fake } = storeOn(backend)
    // Another device saved a newer cover at revision 4.
    const server = serverCopy({ title: 'Stored', cover: { assetId: NEWER_COVER } }, 4, {
      images: [storedImage(COVER), storedImage(NEWER_COVER)],
      complete: true,
    })
    const session = await restoreInto(store, server)
    await advance(SAVE_DELAY_MS)
    // The save is made on the copy's base: the server answers it with a conflict (row 5), it is
    // never written over revision 4 as if it were the newer one.
    expect(fake.calls[0]?.request.baseRevision).toBe(3)
    expect(session.getSnapshot().stored.coverAssetId).toBe(NEWER_COVER)
  })
})
