// The session's resolver: what each reference draws, what a save writes, what a paste keeps.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { type ImageListing, type ImageRef, createSessionImages } from './images'
import { createUploadQueue } from './queue'
import { type UploadTransport, createUploadSession } from './session'

const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])

function imageFile(): File {
  return {
    size: 1_000,
    type: 'image/jpeg',
    slice: () => ({ arrayBuffer: () => Promise.resolve(JPEG.buffer) }),
  } as unknown as File
}

beforeEach(() => {
  let made = 0
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    value: () => `blob:http://localhost/${++made}`,
  })
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: () => undefined })
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
})

afterEach(() => {
  vi.useRealTimers()
  Reflect.deleteProperty(URL, 'createObjectURL')
  Reflect.deleteProperty(URL, 'revokeObjectURL')
})

const stored = (id: string) => ({
  id,
  url: `https://images.example/i/${id}.webp`,
  width: 800,
  height: 600,
})

function setup(listing: ImageListing | null, confirm?: UploadTransport['confirm']) {
  const onBodyChanged = vi.fn()
  const transport: UploadTransport = {
    createUpload: () =>
      Promise.resolve({
        id: 'new-asset',
        uploadUrl: 'https://uploads.example/u/new?sig=secret',
        headers: { 'content-type': 'image/jpeg' },
        lifetimeMs: 300_000,
      }),
    put: () => Promise.resolve(),
    confirm: confirm ?? ((id) => Promise.resolve(stored(id))),
  }
  const network = { online: () => true, subscribe: () => () => undefined }
  const images = createSessionImages({
    listing,
    onBodyChanged,
    createUploads: (onReady) =>
      createUploadSession({
        transport,
        draft: {
          draftId: 'draft-1',
          wait: { kind: 'saving' },
          ensureStored: () => undefined,
          subscribe: () => () => undefined,
        },
        network,
        queue: createUploadQueue(),
        onReady,
      }),
  })
  return { images, onBodyChanged }
}

const tick = () => vi.advanceTimersByTimeAsync(0)

describe('resolve', () => {
  test('a stored image in the listing draws from the listing', () => {
    const { images } = setup({ images: [stored('a')], complete: true })
    expect(images.resolve({ assetId: 'a' })).toEqual({
      phase: 'stored',
      assetId: 'a',
      src: 'https://images.example/i/a.webp',
      width: 800,
      height: 600,
    })
  })

  test('an id not in a complete listing is missing', () => {
    const { images } = setup({ images: [stored('a')], complete: true })
    expect(images.resolve({ assetId: 'b' })).toEqual({ phase: 'missing', assetId: 'b' })
  })

  test('an id not in a cut listing, or with no listing, is unknown, not missing', () => {
    expect(
      setup({ images: [stored('a')], complete: false }).images.resolve({ assetId: 'b' }),
    ).toEqual({ phase: 'unknown', assetId: 'b' })
    expect(setup(null).images.resolve({ assetId: 'b' })).toEqual({ phase: 'unknown', assetId: 'b' })
  })

  test('an upload of this session resolves to its state, and to the asset once ready', async () => {
    const { images, onBodyChanged } = setup({ images: [], complete: true })
    const uploadId = images.add(imageFile())
    expect(images.resolve({ uploadId })).toMatchObject({ phase: 'upload', uploadId })
    await tick()
    expect(images.resolve({ uploadId })).toMatchObject({
      phase: 'upload',
      upload: { phase: 'ready', assetId: 'new-asset' },
    })
    expect(onBodyChanged).toHaveBeenCalledTimes(1)
    // The same asset named by id draws too, though the page's listing never had it
    expect(images.resolve({ assetId: 'new-asset' })).toMatchObject({ phase: 'stored' })
  })

  test('an upload id this session never made is foreign', () => {
    const { images } = setup({ images: [], complete: true })
    expect(images.resolve({ uploadId: 'up-from-another-tab' })).toEqual({
      phase: 'foreign',
      uploadId: 'up-from-another-tab',
    })
  })

  test('a node with a url of its own is drawn from the session, never from that url', () => {
    const { images } = setup({ images: [stored('a')], complete: true })
    const pasted = { assetId: 'a', url: 'https://example.invalid/x.gif' } as ImageRef
    expect(JSON.stringify(images.resolve(pasted))).not.toContain('example.invalid')
    const urlOnly = { url: 'https://example.invalid/x.gif' } as unknown as ImageRef
    expect(JSON.stringify(images.resolve(urlOnly))).not.toContain('example.invalid')
  })
})

describe('savedRef', () => {
  test('writes an asset for a stored, an unknown, and a ready upload; leaves out the rest', async () => {
    const { images } = setup({ images: [stored('a')], complete: false })
    expect(images.savedRef({ assetId: 'a' })).toEqual({ assetId: 'a' })
    expect(images.savedRef({ assetId: 'not-listed' })).toEqual({ assetId: 'not-listed' })
    expect(images.savedRef({ uploadId: 'up-foreign' })).toBeNull()

    const uploadId = images.add(imageFile())
    expect(images.savedRef({ uploadId })).toBeNull()
    await tick()
    expect(images.savedRef({ uploadId })).toEqual({ assetId: 'new-asset' })
  })

  test('leaves out an image missing from a complete listing', () => {
    const { images } = setup({ images: [], complete: true })
    expect(images.savedRef({ assetId: 'gone' })).toBeNull()
  })

  test('never writes an address', async () => {
    const { images } = setup({ images: [], complete: true })
    const uploadId = images.add(imageFile())
    await tick()
    expect(Object.keys(images.savedRef({ uploadId }) ?? {})).toEqual(['assetId'])
  })
})

describe('a paste', () => {
  test('drops a foreign upload and a missing image, keeps an unknown one', () => {
    const complete = setup({ images: [stored('a')], complete: true }).images
    expect(complete.dropsOnPaste({ uploadId: 'up-from-another-load' })).toBe(true)
    expect(complete.dropsOnPaste({ assetId: 'gone' })).toBe(true)
    expect(complete.dropsOnPaste({ assetId: 'a' })).toBe(false)

    const cut = setup({ images: [], complete: false }).images
    expect(cut.dropsOnPaste({ assetId: 'maybe' })).toBe(false)
  })
})

describe('the listing', () => {
  test('a new listing is read at once, and listeners hear of it', () => {
    const { images } = setup(null)
    const heard = vi.fn()
    images.subscribe(heard)
    const before = images.version()
    images.setListing({ images: [stored('b')], complete: true })
    expect(heard).toHaveBeenCalled()
    expect(images.version()).not.toBe(before)
    expect(images.resolve({ assetId: 'b' })).toMatchObject({ phase: 'stored' })
    expect(images.resolve({ assetId: 'c' })).toMatchObject({ phase: 'missing' })

    images.setListing({ images: [], complete: false })
    expect(images.resolve({ assetId: 'c' })).toMatchObject({ phase: 'unknown' })
  })
})

describe('dispose', () => {
  test('stops the uploads and silences the listeners', async () => {
    const confirm = vi.fn<UploadTransport['confirm']>(() => new Promise(() => undefined))
    const { images } = setup({ images: [], complete: true }, confirm)
    const heard = vi.fn()
    images.subscribe(heard)
    const uploadId = images.add(imageFile())
    await tick()
    heard.mockClear()
    const signal = confirm.mock.calls[0]?.[1]
    expect(signal?.aborted).toBe(false)
    images.dispose()
    await tick()
    expect(signal?.aborted).toBe(true)
    expect(heard).not.toHaveBeenCalled()
    images.setListing({ images: [], complete: true })
    expect(heard).not.toHaveBeenCalled()
    expect(images.resolve({ uploadId })).toMatchObject({ phase: 'upload' })
  })
})
