// A conflict's three choices with the draft's images (#72 with #76), through the real store, the
// real save queue and the real upload session, with the fake transports.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { conflictWith, savedCopy, storedBody } from '../../../test/draft-conflict'
import { bodyOf, createFakeSaving, settleTimers } from '../../../test/draft-saving'
import { controlledTransport, imageFile, storedImage, stubPreviews } from '../../../test/uploads'
import { keepBothOffer } from './conflict-copy'
import { SAVE_DELAY_MS } from './draft-save-queue'
import { type Draft, type DraftCopy, DraftStore, initialDraft } from './draft-store'
import { copyFromSaved, listingOf } from './loaded-draft'
import { sessionImagesFactory } from './session-images'

const ID = '01JF0000000000000000000000'
/** An image this page's listing holds */
const KNOWN = '01JFASSETKNOWN000000000000'
/** Images added on another device: the saved copy names them, this page never listed them */
const OTHER_COVER = '01JFASSETOTHERCOVER0000000'
const OTHER_TILE = '01JFASSETOTHERTILE00000000'
const OTHER_BODY = '01JFASSETOTHERBODY00000000'

const imageNode = (assetId: string) => ({ type: 'img', assetId, children: [{ text: '' }] })

function copy(draft: Partial<Draft>, revision: number): DraftCopy {
  return {
    draft: { ...initialDraft, ...draft },
    revision,
    stored: { coverAssetId: null, media: [] },
    bodyIssue: null,
    // The page's listing was read in full: an id not in it resolves as missing.
    images: { images: [storedImage(KNOWN)], complete: true },
  }
}

/** The saved copy from another device: a cover, a tile and a body image this page never listed */
const otherDevice = () =>
  savedCopy(ID, {
    title: 'Saved title',
    body: [...storedBody('Saved text'), imageNode(OTHER_BODY)],
    coverAssetId: OTHER_COVER,
    media: [OTHER_TILE],
  })

let previews: ReturnType<typeof stubPreviews>
beforeEach(() => {
  previews = stubPreviews()
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
  previews.restore()
})

/** A draft loaded at revision 4 with `draft`, edited here, whose save met `saved` at 5 */
async function conflicted(draft: Partial<Draft>, saved = otherDevice()) {
  const uploads = controlledTransport()
  const fake = createFakeSaving()
  const store = new DraftStore({ images: sessionImagesFactory(() => uploads.deps()) })
  store.enableSaving(fake.saving)
  const session = store.open(ID, copy({ title: 'Mine', body: bodyOf('My text'), ...draft }, 4))
  const images = session.images
  if (!images) throw new Error('expected images')
  session.updateDraft({ title: 'Mine, edited' })
  await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
  const first = fake.calls[0]
  if (!first) throw new Error('No save was sent')
  await first.answer(conflictWith(saved))
  return { ...fake, uploads, store, session, images, saved }
}

/** Lets upload `n` go from opened to ready */
async function finishUpload(uploads: ReturnType<typeof controlledTransport>, n: number) {
  await settleTimers()
  uploads.finishPut(n)
  await settleTimers()
  uploads.confirm(n)
  await settleTimers()
}

describe('J1a, R2: Use the saved copy draws what the page knew at once, and learns the rest', () => {
  /** The other device's copy, with a picture this page knew beside the ones it never listed */
  const withKnown = () =>
    savedCopy(ID, {
      title: 'Saved title',
      body: [...storedBody('Saved text'), imageNode(KNOWN), imageNode(OTHER_BODY)],
      coverAssetId: OTHER_COVER,
      media: [KNOWN, OTHER_TILE],
    })
  const others = [OTHER_COVER, OTHER_TILE, OTHER_BODY]
  const fullListing = () => ({ images: [KNOWN, ...others].map(storedImage), complete: true })

  test('a picture the page knew is drawn with no placeholder; one it never knew is unknown, then drawn once read', async () => {
    const { session, images, saved } = await conflicted({}, withKnown())

    await session.replaceWithCopy(copyFromSaved(saved), saved.updatedAt)

    expect(images.resolve({ assetId: KNOWN })).toMatchObject({ phase: 'stored', assetId: KNOWN })
    // Not in this page's listing: not known yet, so not missing, and offered no Remove.
    for (const assetId of others) expect(images.resolve({ assetId }).phase).toBe('unknown')

    await session.relistImages(() => Promise.resolve(fullListing()))
    for (const assetId of [KNOWN, ...others]) {
      expect(images.resolve({ assetId })).toMatchObject({ phase: 'stored', assetId })
    }
  })

  test('while the read is slow, and after it failed for good, what the page knew is still drawn', async () => {
    const { session, images, saved } = await conflicted({}, withKnown())
    await session.replaceWithCopy(copyFromSaved(saved), saved.updatedAt)

    const read = vi.fn(() => Promise.reject(new Error('offline')))
    const done = session.relistImages(read)
    expect(images.resolve({ assetId: KNOWN }).phase).toBe('stored')
    await vi.advanceTimersByTimeAsync(60_000)
    await done

    expect(images.resolve({ assetId: KNOWN }).phase).toBe('stored')
    expect(images.resolve({ assetId: OTHER_COVER }).phase).toBe('unknown')
  })

  test('a failed read is tried again three times, after 1, 2 and 4 s, and no more', async () => {
    const { session, saved } = await conflicted({}, withKnown())
    await session.replaceWithCopy(copyFromSaved(saved), saved.updatedAt)

    const read = vi.fn(() => Promise.reject(new Error('offline')))
    const done = session.relistImages(read)
    await settleTimers()
    expect(read).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(999)
    expect(read).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(read).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(2000)
    expect(read).toHaveBeenCalledTimes(3)
    await vi.advanceTimersByTimeAsync(4000)
    expect(read).toHaveBeenCalledTimes(4)
    await vi.advanceTimersByTimeAsync(60_000)
    await done
    expect(read).toHaveBeenCalledTimes(4)
  })

  test('one dropped read does not leave the other device’s picture undrawn: the retry draws it', async () => {
    const { session, images, saved } = await conflicted({}, withKnown())
    await session.replaceWithCopy(copyFromSaved(saved), saved.updatedAt)

    const read = vi
      .fn<() => Promise<ReturnType<typeof fullListing>>>()
      .mockRejectedValueOnce(new Error('dropped'))
      .mockResolvedValue(fullListing())
    const done = session.relistImages(read)
    await vi.advanceTimersByTimeAsync(1000)
    await done

    expect(read).toHaveBeenCalledTimes(2)
    expect(images.resolve({ assetId: OTHER_COVER }).phase).toBe('stored')
  })

  test('an answer after the draft was replaced again is not taken, nor is a retry made for it', async () => {
    const { session, images, saved } = await conflicted({}, withKnown())
    await session.replaceWithCopy(copyFromSaved(saved), saved.updatedAt)

    let answer: (listing: { images: []; complete: true }) => void = () => undefined
    const late = session.relistImages(() => new Promise((resolve) => (answer = resolve)))
    await session.replaceWithCopy(copyFromSaved(saved), saved.updatedAt)
    answer({ images: [], complete: true })
    await late
    // An empty, complete listing taken in would have made the copy's images missing.
    expect(images.resolve({ assetId: OTHER_COVER }).phase).toBe('unknown')
    expect(images.resolve({ assetId: KNOWN }).phase).toBe('stored')

    const read = vi.fn(() => Promise.reject(new Error('offline')))
    const failing = session.relistImages(read)
    await settleTimers()
    await session.replaceWithCopy(copyFromSaved(saved), saved.updatedAt)
    await vi.advanceTimersByTimeAsync(60_000)
    await failing
    expect(read).toHaveBeenCalledTimes(1)
  })
})

describe('J1b: Use the saved copy discards this device’s own pictures', () => {
  test('an upload on its way is canceled, and never lands in the draft later', async () => {
    const { session, images, uploads, saved, calls, applied } = await conflicted({})
    const uploadId = images.add(imageFile('mine.jpg'))
    session.updateDraft({ cover: { uploadId, replaces: null } })
    await settleTimers()
    expect(uploads.calls.createUpload).toHaveBeenCalledTimes(1)

    await session.replaceWithCopy(copyFromSaved(saved), saved.updatedAt)

    expect(images.resolve({ uploadId })).toMatchObject({
      phase: 'upload',
      upload: { phase: 'canceled' },
    })
    await finishUpload(uploads, 1)
    session.updateDraft({ subtitle: 'After' })
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    const save = calls.at(-1)
    await save?.answer(applied(save.request))
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS * 4)
    for (const call of calls) expect(JSON.stringify(call.request)).not.toContain('asset-1')
    expect(session.getSnapshot().draft.cover).toEqual({ assetId: OTHER_COVER })
  })
})

describe('J1c: Keep this version writes this device’s pictures', () => {
  test('as a save of them would: its cover upload once ready, its gallery, over the copy’s', async () => {
    const { session, images, uploads, saved, calls, applied } = await conflicted({
      cover: { assetId: KNOWN },
      media: [{ assetId: KNOWN }],
    })
    const uploadId = images.add(imageFile('mine.jpg'))
    session.updateDraft({ cover: { uploadId, replaces: KNOWN } })
    await finishUpload(uploads, 1)

    const kept = session.keepThisVersion(saved)
    await settleTimers()
    const save = calls.at(-1)
    expect(save?.request).toMatchObject({ id: ID, baseRevision: 5 })
    expect(save?.request.changes).toMatchObject({
      title: 'Mine, edited',
      coverAssetId: 'asset-1',
      media: [KNOWN],
    })
    // The copy's body image is not this version's: the body written is this device's.
    expect(JSON.stringify(save?.request.changes)).not.toContain(OTHER_BODY)
    await save?.answer(applied(save.request))
    await expect(kept).resolves.toEqual({ ok: true })
  })
})

describe('J1d: Keep both makes a copy with no pictures', () => {
  test('no cover, an empty gallery, and no image node of the original draft in its body', async () => {
    const { store, session, saved, calls, applied } = await conflicted({})
    const offer = keepBothOffer(saved)
    if (!offer.offered) throw new Error('Keep both is not offered')
    expect(offer.withoutImages).toBe(true)

    const result = store.keepBoth(session, saved, offer.fields)
    await settleTimers()
    const stepOne = calls[1]
    expect(stepOne?.request.baseRevision).toBe(0)
    expect(stepOne?.request.changes).toMatchObject({
      title: 'Copy of Saved title',
      body: [{ type: 'p', children: [{ text: 'Saved text' }] }],
    })
    const changes = stepOne?.request.changes ?? {}
    expect(changes.coverAssetId ?? null).toBeNull()
    expect(changes.media ?? []).toEqual([])
    const sent = JSON.stringify(stepOne?.request)
    for (const id of [OTHER_COVER, OTHER_TILE, OTHER_BODY, KNOWN]) expect(sent).not.toContain(id)

    await stepOne?.answer(applied(stepOne.request))
    await expect(result).resolves.toMatchObject({ ok: true })
  })
})

describe('the listing and the session', () => {
  test('j1l: a picture list the server cut is a listing that is not complete: an unlisted picture is unknown, never missing', async () => {
    const { session, images, saved } = await conflicted({})
    await session.replaceWithCopy(copyFromSaved(saved), saved.updatedAt)

    const cut = {
      images: [{ id: KNOWN, url: 'https://cdn/k', width: 1, height: 1 }],
      complete: false,
    }
    await session.relistImages(() => Promise.resolve(listingOf(cut)))

    expect(images.resolve({ assetId: KNOWN }).phase).toBe('stored')
    expect(images.resolve({ assetId: OTHER_COVER }).phase).toBe('unknown')
  })

  test('r2g: a session dropped while its pictures are read takes no answer and makes no further try', async () => {
    const { session, saved } = await conflicted({})
    await session.replaceWithCopy(copyFromSaved(saved), saved.updatedAt)

    const read = vi.fn(() => Promise.reject(new Error('offline')))
    const done = session.relistImages(read)
    await settleTimers()
    expect(read).toHaveBeenCalledTimes(1)
    session.drop()
    await vi.advanceTimersByTimeAsync(60_000)
    await done
    expect(read).toHaveBeenCalledTimes(1)

    let answer: (listing: { images: []; complete: true }) => void = () => undefined
    const setListing = vi.spyOn(session, 'setImageListing')
    const late = session.relistImages(() => new Promise((resolve) => (answer = resolve)))
    answer({ images: [], complete: true })
    await late
    expect(setListing).not.toHaveBeenCalled()
  })
})

describe('j1g: a conflict whose copy holds what this draft holds opens no dialog', () => {
  test('a cover uploaded on this page and ready included: the draft is saved at the copy’s revision', async () => {
    const uploads = controlledTransport()
    const fake = createFakeSaving()
    const store = new DraftStore({ images: sessionImagesFactory(() => uploads.deps()) })
    store.enableSaving(fake.saving)
    const session = store.open(ID, copy({ title: 'Mine', body: bodyOf('My text') }, 4))
    const images = session.images
    if (!images) throw new Error('expected images')
    const uploadId = images.add(imageFile('cover.jpg'))
    session.updateDraft({ cover: { uploadId, replaces: null } })
    await finishUpload(uploads, 1)
    session.updateDraft({ title: 'Mine, edited' })
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    const save = fake.calls.at(-1)
    if (!save) throw new Error('No save was sent')

    // Another tab saved the very same: this title, this text, and this page's cover.
    await save.answer(
      conflictWith(
        savedCopy(ID, {
          revision: 5,
          title: 'Mine, edited',
          body: storedBody('My text'),
          coverAssetId: 'asset-1',
          media: [],
        }),
      ),
    )
    await settleTimers()

    expect(session.getSnapshot().save).toMatchObject({ phase: 'saved', unsaved: false })
    expect(session.getSnapshot().revision).toBe(5)
  })
})
