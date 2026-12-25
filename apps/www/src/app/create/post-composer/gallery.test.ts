import { MEDIA_LIMIT } from '@hux/content'

import { describe, expect, test, vi } from 'vitest'

import type { SessionImages } from '@/lib/uploads/images'

import { galleryAfterAdding, galleryAfterRemoving } from './gallery'

function fakeImages() {
  let made = 0
  const add = vi.fn(() => `up-${++made}`)
  const cancel = vi.fn()
  return { images: { add, cancel } as unknown as SessionImages, add, cancel }
}

const file = () => new File(['x'], 'x.jpg')

describe('adding to the gallery', () => {
  test('appends one upload per file, in picker order', () => {
    const { images } = fakeImages()
    expect(galleryAfterAdding([{ assetId: 'A' }], [file(), file()], images)).toEqual([
      { assetId: 'A' },
      { uploadId: 'up-1' },
      { uploadId: 'up-2' },
    ])
  })

  test(`stops at ${MEDIA_LIMIT}, counting images still uploading, and uploads nothing past it`, () => {
    const { images, add } = fakeImages()
    const media = Array.from({ length: MEDIA_LIMIT - 1 }, (_, n) => ({ uploadId: `held-${n}` }))
    const next = galleryAfterAdding(media, [file(), file(), file()], images)
    expect(next).toHaveLength(MEDIA_LIMIT)
    expect(add).toHaveBeenCalledTimes(1)
  })
})

describe('removing from the gallery', () => {
  test('cancels the upload the gallery no longer shows', () => {
    const { images, cancel } = fakeImages()
    const next = galleryAfterRemoving([{ assetId: 'A' }, { uploadId: 'up-1' }], 1, images)
    expect(next).toEqual([{ assetId: 'A' }])
    expect(cancel).toHaveBeenCalledWith('up-1')
  })

  test('keeps an upload that still shows at another place, and cancels nothing for a stored one', () => {
    const { images, cancel } = fakeImages()
    galleryAfterRemoving([{ uploadId: 'up-1' }, { uploadId: 'up-1' }], 0, images)
    galleryAfterRemoving([{ assetId: 'A' }], 0, images)
    expect(cancel).not.toHaveBeenCalled()
  })
})
