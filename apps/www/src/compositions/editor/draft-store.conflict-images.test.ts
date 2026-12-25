// A conflict's three choices with the draft's images (#72 with #76), through the real store, the
// real save queue and the real upload session, with the fake transports.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { conflictWith, savedCopy, storedBody } from '../../../test/draft-conflict'
import { bodyOf, createFakeSaving, settleTimers } from '../../../test/draft-saving'
import { controlledTransport, imageFile, storedImage, stubPreviews } from '../../../test/uploads'
import { keepBothOffer } from './conflict-copy'
import { SAVE_DELAY_MS } from './draft-save-queue'
import { type Draft, type DraftCopy, DraftStore, initialDraft } from './draft-store'
import { copyFromSaved } from './loaded-draft'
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

describe('J1a: Use the saved copy draws the images another device added, never as missing', () => {
  test('before the page reads them again they are unknown, not missing; after, they are drawn', async () => {
    const { session, images, saved } = await conflicted({})

    await session.replaceWithCopy(copyFromSaved(saved), saved.updatedAt)

    // Not in this page's listing, which was complete: still not missing, since it is not known.
    for (const assetId of [OTHER_COVER, OTHER_TILE, OTHER_BODY]) {
      expect(images.resolve({ assetId }).phase).toBe('unknown')
    }
    // The page reads the draft's images again: they are drawn.
    const listing = {
      images: [storedImage(OTHER_COVER), storedImage(OTHER_TILE), storedImage(OTHER_BODY)],
      complete: true,
    }
    await session.relistImages(() => Promise.resolve(listing))
    for (const assetId of [OTHER_COVER, OTHER_TILE, OTHER_BODY]) {
      expect(images.resolve({ assetId })).toMatchObject({ phase: 'stored', assetId })
    }
  })

  test('a read that fails, or answers after the draft was replaced again, changes nothing', async () => {
    const { session, images, saved } = await conflicted({})
    await session.replaceWithCopy(copyFromSaved(saved), saved.updatedAt)

    await session.relistImages(() => Promise.reject(new Error('offline')))
    expect(images.resolve({ assetId: OTHER_COVER }).phase).toBe('unknown')

    let answer: (listing: { images: []; complete: true }) => void = () => undefined
    const late = session.relistImages(() => new Promise((resolve) => (answer = resolve)))
    await session.replaceWithCopy(copyFromSaved(saved), saved.updatedAt)
    answer({ images: [], complete: true })
    await late
    // An empty, complete listing taken in would have made the copy's images missing.
    expect(images.resolve({ assetId: OTHER_COVER }).phase).toBe('unknown')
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
