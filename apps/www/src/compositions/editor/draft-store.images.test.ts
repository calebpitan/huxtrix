// A draft's images through the real save queue and the real upload session: what `draft.save`
// is sent while uploads are in flight, once they are ready, and when they fail.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { localPublishProblems } from '@/app/create/publish/local-check'
import { UploadCallError } from '@/lib/uploads/session'

import { bodyOf, createFakeSaving, settleTimers } from '../../../test/draft-saving'
import { controlledTransport, imageFile, stubPreviews, textFile } from '../../../test/uploads'
import { SAVE_DELAY_MS, type SaveRequest } from './draft-save-queue'
import { type Draft, type DraftCopy, DraftStore, initialDraft } from './draft-store'
import { sessionImagesFactory } from './session-images'

const ID = '01JF0000000000000000000000'

function copy(draft: Partial<Draft>, revision: number, extra: Partial<DraftCopy> = {}): DraftCopy {
  return {
    draft: { ...initialDraft, ...draft },
    revision,
    stored: { coverAssetId: null, media: [] },
    bodyIssue: null,
    images: { images: [], complete: true },
    ...extra,
  }
}

let previews: ReturnType<typeof stubPreviews>

beforeEach(() => {
  previews = stubPreviews()
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
  previews.restore()
})

function setup() {
  const uploads = controlledTransport()
  const fake = createFakeSaving()
  const factory = sessionImagesFactory(() => uploads.deps())
  /** How many times a session's images were built */
  const built = { count: 0 }
  const store = new DraftStore({
    images: (options) => {
      built.count += 1
      return factory(options)
    },
  })
  store.enableSaving(fake.saving)
  return { store, uploads, built, ...fake }
}

/** Every upload id, asset id and URL a save request carries, anywhere in it */
function namesIn(request: SaveRequest | undefined): string {
  return JSON.stringify(request ?? null)
}

/** Lets an upload go from added to ready: open, PUT, confirm */
async function finishUpload(uploads: ReturnType<typeof controlledTransport>, n: number) {
  await settleTimers()
  uploads.finishPut(n)
  await settleTimers()
  uploads.confirm(n)
  await settleTimers()
}

describe('a new draft with uploads in flight', () => {
  test('its first save carries no cover and an empty gallery; each ready upload is saved after', async () => {
    const { store, uploads, calls, applied } = setup()
    const session = store.open(null)
    const images = session.images
    if (!images) throw new Error('expected images')

    const coverId = images.add(imageFile('cover.jpg'))
    const galleryId = images.add(imageFile('one.jpg'))
    session.updateDraft({
      title: 'Pictures',
      cover: { uploadId: coverId, replaces: null },
      media: [{ uploadId: galleryId }],
    })
    await settleTimers()

    // The images asked for the first save: it goes now, and names no image.
    expect(calls).toHaveLength(1)
    const first = calls[0]
    expect(first?.request.baseRevision).toBe(0)
    expect(first?.request.changes).toMatchObject({
      title: 'Pictures',
      coverAssetId: null,
      media: [],
    })
    expect(namesIn(first?.request)).not.toContain(coverId)
    expect(namesIn(first?.request)).not.toContain(galleryId)
    expect(uploads.calls.createUpload).not.toHaveBeenCalled()

    await first?.answer(applied(first.request))
    // The draft has its id: the uploads start by themselves, with no Retry.
    await settleTimers()
    expect(uploads.calls.createUpload).toHaveBeenCalledTimes(2)
    expect(uploads.calls.createUpload.mock.calls[0]?.[0]).toMatchObject({
      draftId: first?.request.id,
    })

    // The cover is ready first: the next save carries it, and only it. Only its field is marked:
    // the body, which shows no upload, is not.
    const queue = session.saveQueue
    if (!queue) throw new Error('expected a queue')
    const marked = vi.spyOn(queue, 'markChanged')
    await finishUpload(uploads, 1)
    expect(marked.mock.calls).toEqual([['coverAssetId']])
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(calls).toHaveLength(2)
    expect(calls[1]?.request.changes).toEqual({ coverAssetId: 'asset-1' })
    await calls[1]?.answer(applied(calls[1].request))

    marked.mockClear()
    await finishUpload(uploads, 2)
    expect(marked.mock.calls).toEqual([['media']])
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(calls[2]?.request.changes).toEqual({ media: ['asset-2'] })
    await calls[2]?.answer(applied(calls[2].request))
    expect(session.hasUnsavedChanges).toBe(false)
  })
})

describe('what a save of a stored draft carries', () => {
  test('an upload id and a node with only a url never reach draft.save; a ready node is exactly four keys', async () => {
    const { store, uploads, calls, applied } = setup()
    const session = store.open(ID, copy({ title: 'Stored', body: bodyOf('Words') }, 3))
    const images = session.images
    if (!images) throw new Error('expected images')

    const uploadId = images.add(imageFile())
    session.setContent([
      { type: 'p', children: [{ text: 'New words' }] },
      {
        type: 'img',
        id: 'node-1',
        uploadId,
        url: 'blob:http://localhost/x',
        children: [{ text: '' }],
      },
      { type: 'img', id: 'node-2', url: 'https://old.example/a.png', children: [{ text: '' }] },
    ])
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)

    // Pending: the body is saved without the node, and nothing names the upload or the address.
    expect(calls).toHaveLength(1)
    expect(calls[0]?.request.changes.body).toEqual([
      { type: 'p', children: [{ text: 'New words' }] },
    ])
    expect(namesIn(calls[0]?.request)).not.toContain(uploadId)
    expect(namesIn(calls[0]?.request)).not.toContain('old.example')
    expect(namesIn(calls[0]?.request)).not.toContain('blob:')
    await calls[0]?.answer(applied(calls[0].request))

    await finishUpload(uploads, 1)
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    // Ready: the body changes, though no node did; the cover and the gallery, unchanged, are not sent.
    expect(calls).toHaveLength(2)
    const changes = calls[1]?.request.changes
    expect(Object.keys(changes ?? {})).toEqual(['body'])
    expect(changes?.body).toEqual([
      { type: 'p', children: [{ text: 'New words' }] },
      { type: 'img', id: 'node-1', assetId: 'asset-1', children: [{ text: '' }] },
    ])
    expect(namesIn(calls[1]?.request)).not.toContain(uploadId)
    expect(namesIn(calls[1]?.request)).not.toContain('old.example')
  })

  test('a failed upload is never saved: the gallery goes without it, the body drops its node', async () => {
    const { store, calls } = setup()
    const session = store.open(
      ID,
      copy({ title: 'Stored', media: [{ assetId: 'kept' }] }, 3, {
        stored: { coverAssetId: null, media: ['kept'] },
      }),
    )
    const images = session.images
    if (!images) throw new Error('expected images')

    const bad = images.add(textFile())
    await settleTimers()
    expect(images.resolve({ uploadId: bad })).toMatchObject({ upload: { phase: 'failed' } })
    session.updateDraft({ title: 'Changed', media: [{ assetId: 'kept' }, { uploadId: bad }] })
    session.setContent([
      { type: 'p', children: [{ text: 'Typed' }] },
      { type: 'img', id: 'n', uploadId: bad, children: [{ text: '' }] },
    ])
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)

    expect(calls).toHaveLength(1)
    const changes = calls[0]?.request.changes
    // The gallery the save would write is the one stored: unchanged, so not sent at all.
    expect(changes).not.toHaveProperty('media')
    expect(changes?.body).toEqual([{ type: 'p', children: [{ text: 'Typed' }] }])
    expect(namesIn(calls[0]?.request)).not.toContain(bad)
  })

  test('while a replacement cover uploads, or after it failed, the saved cover is the one it replaces', async () => {
    const { store, uploads, calls, applied } = setup()
    const session = store.open(
      ID,
      copy({ cover: { assetId: 'old-cover' } }, 3, {
        stored: { coverAssetId: 'old-cover', media: [] },
      }),
    )
    const images = session.images
    if (!images) throw new Error('expected images')

    const next = images.add(imageFile())
    session.updateDraft({ title: 'Changed', cover: { uploadId: next, replaces: 'old-cover' } })
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    // Uploading: the cover is still the old one, so it is not sent.
    expect(calls[0]?.request.changes).toEqual({ title: 'Changed' })
    await calls[0]?.answer(applied(calls[0].request))

    await settleTimers()
    uploads.finishPut(1)
    await settleTimers()
    uploads.refuse(
      1,
      new UploadCallError({ kind: 'refused', reason: 'asset-too-many-pixels', status: 422 }),
    )
    await settleTimers()
    expect(images.resolve({ uploadId: next })).toMatchObject({ upload: { phase: 'failed' } })
    session.updateDraft({ subtitle: 'After the failure' })
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(calls[1]?.request.changes).toEqual({ subtitle: 'After the failure' })
    expect(session.hasUnsavedChanges).toBe(true)
  })
})

describe('the draft gate', () => {
  test('a first save that stops shows its line with Retry, and Retry asks for the save again', async () => {
    const { store, calls } = setup()
    const session = store.open(null)
    const images = session.images
    if (!images) throw new Error('expected images')

    const uploadId = images.add(imageFile())
    session.updateDraft({ media: [{ uploadId }] })
    await settleTimers()
    expect(calls).toHaveLength(1)
    await calls[0]?.answer({ kind: 'refused', reason: 'draft-limit-reached' })
    await settleTimers()

    expect(images.resolve({ uploadId })).toMatchObject({
      phase: 'upload',
      upload: {
        phase: 'waiting-for-draft',
        wait: { kind: 'stopped', reason: 'draft-limit-reached' },
      },
    })
    // It does not go on by itself: publish is not held waiting for it, it counts as failed.
    await expect(store.settleImages(null)).resolves.toEqual({ failed: 1, fields: ['media'] })

    images.retry(uploadId)
    await settleTimers()
    expect(calls).toHaveLength(2)
    expect(calls[1]?.request).toMatchObject({ baseRevision: 0, changes: { media: [] } })
  })
})

describe('settleImages', () => {
  test('every session held for the draft is waited for, and its failures counted and named', async () => {
    const { store, uploads, calls, applied } = setup()
    // A new draft whose first save is on its way, under the id minted for it, with a picture in its
    // body waiting for that save ...
    const first = store.open(null)
    const waiting = first.images?.add(imageFile())
    if (!waiting) throw new Error('expected images')
    first.setContent([{ type: 'img', id: 'n', uploadId: waiting, children: [{ text: '' }] }])
    first.updateDraft({ title: 'First' })
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    const minted = calls[0]?.request.id
    if (!minted) throw new Error('expected a first save')
    // ... and a second session held under that same id, with a cover uploading.
    const second = store.open(minted, copy({}, 3))
    expect(second).not.toBe(first)
    const images = second.images
    if (!images) throw new Error('expected images')
    const uploadId = images.add(imageFile())
    second.updateDraft({ cover: { uploadId, replaces: null } })
    await settleTimers()

    let answer: unknown = null
    void store.settleImages(minted).then((settled) => {
      answer = settled
    })
    await settleTimers()
    expect(answer).toBeNull()

    uploads.finishPut(1)
    await settleTimers()
    uploads.refuse(
      1,
      new UploadCallError({ kind: 'refused', reason: 'asset-too-many-pixels', status: 422 }),
    )
    await settleTimers()
    // The first session's picture is still waiting for its draft.
    expect(answer).toBeNull()

    await calls[0]?.answer(applied(calls[0].request))
    await settleTimers()
    uploads.finishPut(2)
    await settleTimers()
    uploads.refuse(
      2,
      new UploadCallError({ kind: 'refused', reason: 'asset-too-many-pixels', status: 422 }),
    )
    await settleTimers()
    // Each failure counted; the fields in the order cover, media, body, not the sessions' order.
    expect(answer).toEqual({ failed: 2, fields: ['cover', 'body'] })
  })

  test('the failed fields come in the order cover, media, body, whatever order they failed in', async () => {
    const { store, uploads } = setup()
    const session = store.open(ID, copy({}, 3))
    const images = session.images
    if (!images) throw new Error('expected images')
    const body = images.add(imageFile())
    const media = images.add(imageFile())
    const cover = images.add(imageFile())
    session.setContent([{ type: 'img', id: 'n', uploadId: body, children: [{ text: '' }] }])
    session.updateDraft({
      media: [{ uploadId: media }],
      cover: { uploadId: cover, replaces: null },
    })
    await settleTimers()
    const refused = new UploadCallError({
      kind: 'refused',
      reason: 'asset-too-many-pixels',
      status: 422,
    })
    // The gallery's fails first, then the body's, then the cover's.
    for (const n of [2, 1, 3]) {
      uploads.finishPut(n)
      await settleTimers()
      uploads.refuse(n, refused)
      await settleTimers()
    }
    await expect(store.settleImages(ID)).resolves.toEqual({
      failed: 3,
      fields: ['cover', 'media', 'body'],
    })
  })

  test('a wait that is on when the images end answers failed, and builds no new images', async () => {
    const { store, built } = setup()
    const session = store.open(ID, copy({}, 3))
    const images = session.images
    if (!images) throw new Error('expected images')
    const uploadId = images.add(imageFile())
    session.updateDraft({ cover: { uploadId, replaces: null } })
    expect(built.count).toBe(1)

    const settled = store.settleImages(ID)
    await settleTimers()
    // The layout unmounts while publish waits.
    store.dispose()

    await expect(settled).resolves.toEqual({ failed: 1, fields: ['cover'] })
    expect(built.count).toBe(1)
  })

  test('answers at once with none failed when the draft shows no upload', async () => {
    const { store } = setup()
    store.open(ID, copy({}, 3))
    await expect(store.settleImages(ID)).resolves.toEqual({ failed: 0, fields: [] })
    await expect(store.settleImages('01JF0000000000000000000009')).resolves.toEqual({
      failed: 0,
      fields: [],
    })
  })

  test('waits while an upload the draft shows is in flight, then answers none failed', async () => {
    const { store, uploads } = setup()
    const session = store.open(ID, copy({}, 3))
    const images = session.images
    if (!images) throw new Error('expected images')
    const uploadId = images.add(imageFile())
    session.updateDraft({ cover: { uploadId, replaces: null } })

    let answer: unknown = null
    void store.settleImages(ID).then((settled) => {
      answer = settled
    })
    await settleTimers()
    // Uploading.
    expect(answer).toBeNull()
    uploads.finishPut(1)
    await settleTimers()
    // Processing.
    expect(answer).toBeNull()
    uploads.confirm(1)
    await settleTimers()
    expect(answer).toEqual({ failed: 0, fields: [] })
  })

  test('counts what the draft shows that failed, was canceled or is from another page', async () => {
    const { store } = setup()
    const session = store.open(ID, copy({}, 3))
    const images = session.images
    if (!images) throw new Error('expected images')
    const failed = images.add(textFile())
    const canceled = images.add(imageFile())
    const removed = images.add(textFile())
    await settleTimers()
    images.cancel(canceled)
    session.updateDraft({
      cover: { uploadId: failed, replaces: null },
      media: [{ uploadId: canceled }],
    })
    session.setContent([{ type: 'img', uploadId: 'from-another-tab', children: [{ text: '' }] }])

    // The removed upload failed too, but nothing shows it: it does not count.
    expect(images.resolve({ uploadId: removed })).toMatchObject({ upload: { phase: 'failed' } })
    await expect(store.settleImages(ID)).resolves.toEqual({
      failed: 3,
      fields: ['cover', 'media', 'body'],
    })
  })

  test('an image removed while it waits no longer holds the wait', async () => {
    const { store } = setup()
    const session = store.open(ID, copy({}, 3))
    const images = session.images
    if (!images) throw new Error('expected images')
    const uploadId = images.add(imageFile())
    session.updateDraft({ media: [{ uploadId }] })

    const settled = store.settleImages(ID)
    await settleTimers()
    session.updateDraft({ media: [] })
    images.cancel(uploadId)
    await expect(settled).resolves.toEqual({ failed: 0, fields: [] })
  })

  test('rejects with an AbortError when its signal aborts, or was aborted', async () => {
    const { store } = setup()
    const session = store.open(null)
    const images = session.images
    if (!images) throw new Error('expected images')
    // Waits for a draft whose first save is never answered.
    const uploadId = images.add(imageFile())
    session.updateDraft({ media: [{ uploadId }] })

    const controller = new AbortController()
    const settled = store.settleImages(null, controller.signal)
    await settleTimers()
    controller.abort()
    await expect(settled).rejects.toMatchObject({ name: 'AbortError' })
    await expect(store.settleImages(null, AbortSignal.abort())).rejects.toMatchObject({
      name: 'AbortError',
    })
  })
})

describe('a dropped draft', () => {
  test('an upload in flight when its draft is deleted is canceled, and nothing saves after', async () => {
    const { store, uploads, calls } = setup()
    const session = store.open(ID, copy({ title: 'Stored' }, 3))
    const images = session.images
    if (!images) throw new Error('expected images')
    const uploadId = images.add(imageFile())
    session.updateDraft({ cover: { uploadId, replaces: null } })
    await settleTimers()
    expect(uploads.calls.put).toHaveBeenCalledTimes(1)
    const signal = uploads.calls.put.mock.calls[0]?.[2].signal

    const paused = await store.pauseSaving(ID)
    paused.drop()

    expect(signal?.aborted).toBe(true)
    expect(previews.live()).toBe(0)
    // An answer that comes late changes nothing: no save is sent for the gone draft.
    uploads.finishPut(1)
    uploads.confirm(1)
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS * 4)
    expect(calls).toHaveLength(0)

    // A change to the dropped session makes no queue and sends nothing.
    session.updateDraft({ title: 'After the delete' })
    expect(session.saveQueue).toBeNull()
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS * 4)
    expect(calls).toHaveLength(0)
  })
})

test('a post of pictures only: the local check passes, the uploads settle, the last save carries them', async () => {
  const { store, uploads, calls, applied } = setup()
  const session = store.open(ID, copy({ type: 'post', body: bodyOf('') }, 3))
  const images = session.images
  if (!images) throw new Error('expected images')
  const uploadId = images.add(imageFile())
  session.updateDraft({ media: [{ uploadId }] })

  // In publish's order: the local check, then the wait for the uploads, then the last save.
  const draft = session.draftRef.current
  expect(localPublishProblems(draft, { spaces: [], spacesState: 'loading', images })).toEqual([])
  const settled = store.settleImages(ID)
  await finishUpload(uploads, 1)
  await expect(settled).resolves.toEqual({ failed: 0, fields: [] })

  const flushed = session.flush()
  await settleTimers()
  const last = calls.at(-1)
  expect(last?.request.changes.media).toEqual(['asset-1'])
  await last?.answer(applied(last.request))
  await expect(flushed).resolves.toMatchObject({ ok: true, id: ID })
})

describe('a stored image the listing lacks', () => {
  const GONE = '01JFGONE000000000000000000'
  const ALSO_GONE = '01JFGONE000000000000000001'

  test('is written as it is, in the cover, the gallery and the body, though the page draws it missing', async () => {
    const { store, calls } = setup()
    const session = store.open(ID, copy({}, 3))
    // What a restored copy or another device can put in the draft: ids this page's listing lacks.
    session.updateDraft({ cover: { assetId: GONE }, media: [{ assetId: ALSO_GONE }] })
    session.setContent([{ type: 'img', id: 'n1', assetId: GONE, children: [{ text: '' }] }])
    expect(session.images?.resolve({ assetId: GONE }).phase).toBe('missing')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)

    // A listing can be older than the draft: the server decides, and its refusal can be fixed.
    expect(calls[0]?.request.changes).toMatchObject({ coverAssetId: GONE, media: [ALSO_GONE] })
    expect(calls[0]?.request.changes.body).toEqual([
      { type: 'img', id: 'n1', assetId: GONE, children: [{ text: '' }] },
    ])
  })

  test('the server refusing it stops saving; removing the picture resumes it', async () => {
    const { store, calls, applied } = setup()
    const session = store.open(
      ID,
      copy({ media: [{ assetId: GONE }] }, 3, { stored: { coverAssetId: null, media: [GONE] } }),
    )
    session.updateDraft({ title: 'Changed' })
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    await calls[0]?.answer({ kind: 'refused', reason: 'draft-image-not-usable' })
    expect(session.getSnapshot().save).toMatchObject({
      phase: 'stopped',
      reason: 'draft-image-not-usable',
    })

    // Another change does not send: the same picture would be refused again.
    session.updateDraft({ title: 'Changed again' })
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS * 4)
    expect(calls).toHaveLength(1)

    session.updateDraft({ media: [] })
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(calls).toHaveLength(2)
    expect(calls[1]?.request.changes).toMatchObject({ media: [], title: 'Changed again' })
    await calls[1]?.answer(applied(calls[1].request))
    expect(session.getSnapshot().save).toMatchObject({ phase: 'saved' })
  })
})
