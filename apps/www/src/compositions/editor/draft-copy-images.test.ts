// The recovery copy (#73) and the draft's images (#76): a copy holds what a save writes, the asset
// ids of ready images only, and a restore brings them back as stored references.
import { MEDIA_LIMIT } from '@hux/content'

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import type { ImageListing } from '@/lib/uploads/images'
import type { UploadTransport } from '@/lib/uploads/session'

import {
  copyWrite,
  memoryCopyBackend,
  paragraphJson,
  putRawCopy,
  rawCopies,
} from '../../../test/draft-copies'
import { bodyOf, createFakeSaving } from '../../../test/draft-saving'
import { controlledTransport, imageFile, storedImage, stubPreviews } from '../../../test/uploads'
import { COPY_VERSION, type CopyBackend, createDraftCopies } from './draft-copies'
import { COPY_WRITE_INTERVAL_MS } from './draft-copy-writer'
import { SAVE_DELAY_MS } from './draft-save-queue'
import { type Draft, type DraftCopy, DraftStore, initialDraft } from './draft-store'
import { type ImageUploadDeps, sessionImagesFactory } from './session-images'

const USER = 'user-a'
const STORED = '01JFWR1TE00000000000000001'
/** Asset ids as the server mints them */
const COVER = '01JFC0VER00000000000000001'
const NEWER_COVER = '01JFC0VER00000000000000002'
const PICTURE = '01JFP1CTRE0000000000000001'
const GONE = '01JFG0NE000000000000000001'
/** Three gallery ids, in no sorted order */
const assetIdsInOrder = [
  '01JFGA11ERY000000000000003',
  '01JFGA11ERY000000000000001',
  '01JFGA11ERY000000000000002',
]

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

/** The asset id the server mints for the `n`th upload */
const minted = (n: number) => `01JFM1NTED${String(n).padStart(16, '0')}`

/**
 * The test transport with the server's asset ids: `controlledTransport` names its uploads
 * `asset-<n>`, which no copy holds (a copy holds asset ids only).
 */
function mintingTransport(uploads: ReturnType<typeof controlledTransport>) {
  const inner = uploads.transport
  const toInner = (id: string) => `asset-${String(Number(id.slice('01JFM1NTED'.length)))}`
  const toMinted = (id: string) => minted(Number(id.slice('asset-'.length)))
  const transport: UploadTransport = {
    createUpload: async (input, options) => {
      const opened = await inner.createUpload(input, options)
      return { ...opened, id: toMinted(opened.id) }
    },
    put: (pending, file, options) =>
      inner.put({ ...pending, id: toInner(pending.id) }, file, options),
    confirm: async (id, options) => {
      const image = await inner.confirm(toInner(id), options)
      return { ...image, id: toMinted(image.id) }
    },
  }
  return (): ImageUploadDeps => ({ ...uploads.deps(), transport })
}

/** Lets the `n`th upload go from opened to ready */
async function finish(uploads: ReturnType<typeof controlledTransport>, n: number) {
  // The upload queue sends a few at a time: the `n`th starts once one before it is done.
  for (let turn = 0; turn < 20 && uploads.calls.put.mock.calls.length < n; turn++) {
    await advance(10)
  }
  expect(uploads.calls.put.mock.calls.length).toBeGreaterThanOrEqual(n)
  uploads.finishPut(n)
  await drain()
  uploads.confirm(n)
  await drain()
}

/**
 * A stored draft whose new cover, two new gallery pictures and body image have finished uploading
 * while every save failed; the copy as stored then. Each upload that becomes ready writes the copy
 * a second later, as any change does; with `hide`, the page is then hidden too (the hide handler
 * writes at once), and without it the test lets the write interval pass.
 */
async function copyWithReadyImages({ hide = true }: { hide?: boolean } = {}) {
  const backend = memoryCopyBackend()
  const uploads = controlledTransport()
  const copies = createDraftCopies({ backend, userId: USER, now: () => Date.now() })
  const store = new DraftStore({ copies, images: sessionImagesFactory(mintingTransport(uploads)) })
  const fake = createFakeSaving()
  store.enableSaving(fake.saving)
  store.readRecovery(STORED)
  await drain()
  const session = store.open(STORED, serverCopy({ title: 'Stored' }, 3, listed()))
  const images = session.images
  if (!images) throw new Error('expected images')

  const cover = images.add(imageFile('cover.jpg'))
  const first = images.add(imageFile('first.jpg'))
  const second = images.add(imageFile('second.jpg'))
  const inBody = images.add(imageFile('body.jpg'))
  session.updateDraft({
    title: 'Typed',
    cover: { uploadId: cover, replaces: null },
    media: [{ uploadId: first }, { uploadId: second }],
  })
  session.setContent([
    { type: 'p', children: [{ text: 'Typed words' }] },
    {
      type: 'img',
      id: 'node-1',
      uploadId: inBody,
      url: 'blob:http://localhost/x',
      children: [{ text: '' }],
    },
  ])
  // Every save fails, again and again, while the uploads finish.
  let answered = 0
  const failSaves = async () => {
    while (answered < fake.calls.length) {
      await fake.calls[answered]?.answer({ kind: 'retry' })
      answered += 1
    }
  }
  for (let n = 1; n <= 4; n++) {
    await finish(uploads, n)
    await advance(SAVE_DELAY_MS)
    await failSaves()
  }
  await failSaves()
  expect(session.getSnapshot().save?.unsaved).toBe(true)
  expect(session.readSaved().fields.media).toHaveLength(2)
  if (hide) {
    store.writeCopiesNow()
    await drain()
  } else {
    await advance(COPY_WRITE_INTERVAL_MS)
  }

  const [stored] = (await rawCopies(backend)) as Record<string, unknown>[]
  if (!stored) throw new Error('expected a copy')
  return { backend, stored, fake, session, uploadIds: [cover, first, second, inBody] }
}

describe('what a copy holds once the uploads are ready (planted c4, c5)', () => {
  test('the cover’s asset id and the gallery’s, in order', async () => {
    const { stored } = await copyWithReadyImages()
    expect(stored.fields).toMatchObject({
      title: 'Typed',
      coverAssetId: minted(1),
      media: [minted(2), minted(3)],
    })
  })

  test('the body’s image node with its asset id', async () => {
    const { stored } = await copyWithReadyImages()
    expect(JSON.parse(String(stored.bodyJson))).toEqual([
      { type: 'p', children: [{ text: 'Typed words' }] },
      { type: 'img', id: 'node-1', assetId: minted(4), children: [{ text: '' }] },
    ])
  })

  test('no upload id and no blob address anywhere in the stored value', async () => {
    const { stored, uploadIds } = await copyWithReadyImages()
    const everything = JSON.stringify(stored)
    for (const uploadId of uploadIds) expect(everything).not.toContain(uploadId)
    expect(everything).not.toContain('blob:')
  })

  test('a fresh store restores each of them as a stored reference', async () => {
    const { backend } = await copyWithReadyImages()
    const { store } = storeOn(backend)
    const session = await restoreInto(
      store,
      serverCopy({ title: 'Stored' }, 3, listed(minted(1), minted(2), minted(3), minted(4))),
    )
    const { draft } = session.getSnapshot()
    expect(draft.cover).toEqual({ assetId: minted(1) })
    expect(draft.media).toEqual([{ assetId: minted(2) }, { assetId: minted(3) }])
    expect(JSON.parse(String(draft.body))).toContainEqual(
      expect.objectContaining({ type: 'img', assetId: minted(4) }),
    )
  })
})

/** A copy written by a page as it stored them: `fields` is what that page's code wrote */
async function putEarlierCopy(backend: CopyBackend, fields: Record<string, unknown>) {
  await putRawCopy(backend, {
    v: COPY_VERSION,
    userId: USER,
    draftId: STORED,
    baseRevision: 3,
    writtenAt: Date.now(),
    writer: 'an-earlier-page',
    fields,
    bodyJson: paragraphJson('From the copy'),
    pendingJson: null,
  })
}

describe('the image fields at a restore (planted r5, r6, r9)', () => {
  const server = () =>
    serverCopy(
      { title: 'Stored', cover: { assetId: COVER }, media: [{ assetId: PICTURE }] },
      3,
      listed(COVER, PICTURE, NEWER_COVER, ...assetIdsInOrder),
    )

  test('a copy with no cover in its fields keeps the server’s cover', async () => {
    const backend = memoryCopyBackend()
    const { coverAssetId: _cover, ...rest } = copyWrite(STORED).fields
    await putEarlierCopy(backend, { ...rest, title: 'From the copy', media: [PICTURE] })
    const { store } = storeOn(backend)
    const session = await restoreInto(store, server())
    expect(session.getSnapshot().draft.title).toBe('From the copy')
    expect(session.getSnapshot().draft.cover).toEqual({ assetId: COVER })
  })

  test('a copy with no gallery in its fields keeps the server’s gallery', async () => {
    const backend = memoryCopyBackend()
    const { media: _media, ...rest } = copyWrite(STORED).fields
    await putEarlierCopy(backend, { ...rest, title: 'From the copy', coverAssetId: NEWER_COVER })
    const { store } = storeOn(backend)
    const session = await restoreInto(store, server())
    expect(session.getSnapshot().draft.title).toBe('From the copy')
    expect(session.getSnapshot().draft.media).toEqual([{ assetId: PICTURE }])
  })

  test('three gallery ids come back in the copy’s order', async () => {
    const backend = memoryCopyBackend()
    await writeEarlierCopy(backend, 3, { coverAssetId: null, media: assetIdsInOrder })
    const { store } = storeOn(backend)
    const session = await restoreInto(store, server())
    expect(session.getSnapshot().draft.media).toEqual(
      assetIdsInOrder.map((assetId) => ({ assetId })),
    )
  })
})

describe('a copy whose image fields fail their check is not restored (planted c1 to c3)', () => {
  test.each([
    ['a cover that is not an asset id', { coverAssetId: 'asset-1', media: [] }],
    [
      'a gallery holding one id that is not an asset id',
      { coverAssetId: null, media: [PICTURE, 'upload-2'] },
    ],
    [
      'a gallery longer than the server takes',
      {
        coverAssetId: null,
        media: Array.from({ length: MEDIA_LIMIT + 1 }, (_, n) => minted(n + 1)),
      },
    ],
  ])('%s', async (_name, images) => {
    const backend = memoryCopyBackend()
    await putEarlierCopy(backend, {
      ...copyWrite(STORED).fields,
      title: 'From the copy',
      ...images,
    })
    const { store } = storeOn(backend)
    store.readRecovery(STORED)
    await drain()
    const source = { revision: 3, read: () => serverCopy({ title: 'Stored' }, 3, listed()) }
    const session = store.open(STORED, source)
    expect(store.takeRecovery(STORED, source)).toBe('none')
    expect(session.getSnapshot().draft.title).toBe('Stored')
    expect(await rawCopies(backend)).toEqual([])
  })
})

describe('an upload that becomes ready writes the copy, as a change does (F1)', () => {
  test('saves failing and no hide: the stored copy holds the ready cover, gallery and body image a second later', async () => {
    const { stored } = await copyWithReadyImages({ hide: false })
    expect(stored.fields).toMatchObject({ coverAssetId: minted(1), media: [minted(2), minted(3)] })
    expect(JSON.parse(String(stored.bodyJson))).toContainEqual(
      expect.objectContaining({ type: 'img', assetId: minted(4) }),
    )
  })

  test('that write keeps the request in flight as it was: the frozen retry stays the copy’s pending', async () => {
    const { stored, fake, session } = await copyWithReadyImages({ hide: false })
    // The queue holds the request it sent last, to send again as it was.
    const retried = session.saveQueue?.pendingRequest
    if (!retried) throw new Error('expected a request to send again')
    expect(retried).toEqual(fake.calls.at(-1)?.request)
    expect(stored.pendingJson).toBe(JSON.stringify(retried))
    expect(stored.fields).toMatchObject({ media: [minted(2), minted(3)] })
  })

  test('saves working: the upload finishes, its save is answered, and no copy is left', async () => {
    const backend = memoryCopyBackend()
    const uploads = controlledTransport()
    const copies = createDraftCopies({ backend, userId: USER, now: () => Date.now() })
    const store = new DraftStore({
      copies,
      images: sessionImagesFactory(mintingTransport(uploads)),
    })
    const fake = createFakeSaving()
    store.enableSaving(fake.saving)
    store.readRecovery(STORED)
    await drain()
    const session = store.open(STORED, serverCopy({ title: 'Stored' }, 3, listed()))
    const uploadId = session.images?.add(imageFile('one.jpg'))
    if (!uploadId) throw new Error('expected images')
    session.updateDraft({ media: [{ uploadId }] })
    await finish(uploads, 1)
    for (let turn = 0; turn < 10; turn++) {
      await advance(SAVE_DELAY_MS)
      for (const call of fake.calls.splice(0)) await call.answer(fake.applied(call.request))
      await drain()
    }
    await advance(COPY_WRITE_INTERVAL_MS * 3)
    expect(session.getSnapshot().save?.unsaved).toBe(false)
    expect(await rawCopies(backend)).toEqual([])
  })

  test('an upload the draft no longer shows when it finishes schedules no write', async () => {
    const backend = memoryCopyBackend()
    const uploads = controlledTransport()
    const copies = createDraftCopies({ backend, userId: USER, now: () => Date.now() })
    const store = new DraftStore({
      copies,
      images: sessionImagesFactory(mintingTransport(uploads)),
    })
    const fake = createFakeSaving()
    store.enableSaving(fake.saving)
    store.readRecovery(STORED)
    await drain()
    const session = store.open(STORED, serverCopy({ title: 'Stored' }, 3, listed()))
    const uploadId = session.images?.add(imageFile('one.jpg'))
    if (!uploadId) throw new Error('expected images')
    session.updateDraft({ title: 'Typed', media: [{ uploadId }] })
    session.updateDraft({ media: [] })
    // The title's save goes and is answered: nothing is left to write.
    await advance(SAVE_DELAY_MS)
    for (const call of fake.calls.splice(0)) await call.answer(fake.applied(call.request))
    await advance(COPY_WRITE_INTERVAL_MS * 2)
    expect(session.getSnapshot().save?.unsaved).toBe(false)
    const write = vi.spyOn(copies, 'write')

    await finish(uploads, 1)
    await advance(COPY_WRITE_INTERVAL_MS * 2)
    expect(write).not.toHaveBeenCalled()
  })
})

describe('each kind of upload alone writes the copy when it becomes ready (planted u3, u4)', () => {
  type Kind = 'cover' | 'gallery' | 'body'
  const shows = (session: ReturnType<DraftStore['open']>, kind: Kind, uploadId: string) => {
    if (kind === 'cover') session.updateDraft({ cover: { uploadId, replaces: null } })
    if (kind === 'gallery') session.updateDraft({ media: [{ uploadId }] })
    if (kind === 'body') {
      session.setContent([
        { type: 'p', children: [{ text: 'Typed words' }] },
        { type: 'img', id: 'node-1', uploadId, children: [{ text: '' }] },
      ])
    }
  }
  const holds = (stored: Record<string, unknown>, kind: Kind) => {
    if (kind === 'cover') expect(stored.fields).toMatchObject({ coverAssetId: minted(1) })
    if (kind === 'gallery') expect(stored.fields).toMatchObject({ media: [minted(1)] })
    if (kind === 'body') {
      expect(JSON.parse(String(stored.bodyJson))).toContainEqual(
        expect.objectContaining({ type: 'img', assetId: minted(1) }),
      )
    }
  }

  test.for<Kind>(['cover', 'gallery', 'body'])(
    'only a %s image uploading, saves failing, no hide: a second after it is ready the copy holds it',
    async (kind) => {
      const backend = memoryCopyBackend()
      const uploads = controlledTransport()
      const copies = createDraftCopies({ backend, userId: USER, now: () => Date.now() })
      const store = new DraftStore({
        copies,
        images: sessionImagesFactory(mintingTransport(uploads)),
      })
      const fake = createFakeSaving()
      store.enableSaving(fake.saving)
      store.readRecovery(STORED)
      await drain()
      const session = store.open(STORED, serverCopy({ title: 'Stored' }, 3, listed()))
      const uploadId = session.images?.add(imageFile('one.jpg'))
      if (!uploadId) throw new Error('expected images')
      session.updateDraft({ title: 'Typed' })
      shows(session, kind, uploadId)

      // The save leaves and fails; the copy is written without the picture.
      await advance(SAVE_DELAY_MS)
      for (const call of fake.calls.splice(0)) await call.answer({ kind: 'retry' })
      await advance(COPY_WRITE_INTERVAL_MS)
      const [before] = (await rawCopies(backend)) as Record<string, unknown>[]
      expect(JSON.stringify(before ?? null)).not.toContain(minted(1))

      await finish(uploads, 1)
      await advance(COPY_WRITE_INTERVAL_MS)
      const [stored] = (await rawCopies(backend)) as Record<string, unknown>[]
      if (!stored) throw new Error('expected a copy')
      holds(stored, kind)
    },
  )
})
