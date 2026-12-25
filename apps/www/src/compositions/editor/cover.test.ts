// The cover's rules: what a choice replaces, what Remove brings back, what a save keeps.
import { describe, expect, test, vi } from 'vitest'

import type { ImageRef, ImageView, SessionImages } from '@/lib/uploads/images'
import type { UploadState } from '@/lib/uploads/session'

import { coverAfterChoosing, coverAfterRemoving, savedCoverId } from './cover'

const ready = (assetId: string): UploadState => ({
  phase: 'ready',
  preview: null,
  assetId,
  src: `https://images.test/i/${assetId}.webp`,
  width: 1,
  height: 1,
})
const uploading: UploadState = { phase: 'uploading', preview: null, progress: 0.5 }
const failed: UploadState = {
  phase: 'failed',
  preview: null,
  reason: 'network',
  message: 'x',
  retryable: true,
}

/** Images whose uploads are in the states given, and whose listing holds `listed` */
function imagesWith(uploads: Record<string, UploadState>, listed: string[] = ['OLD']) {
  const resolve = (ref: ImageRef): ImageView => {
    if ('uploadId' in ref) {
      const upload = uploads[ref.uploadId]
      return upload
        ? { phase: 'upload', uploadId: ref.uploadId, upload }
        : { phase: 'foreign', uploadId: ref.uploadId }
    }
    // Confirmed in this session counts as known, as the real resolver keeps them
    const confirmed = Object.values(uploads).some(
      (upload) => upload.phase === 'ready' && upload.assetId === ref.assetId,
    )
    return listed.includes(ref.assetId) || confirmed
      ? { phase: 'stored', assetId: ref.assetId, src: 's', width: 1, height: 1 }
      : { phase: 'missing', assetId: ref.assetId }
  }
  const cancel = vi.fn()
  const images = {
    resolve,
    cancel,
    savedRef: (ref: ImageRef) => {
      const view = resolve(ref)
      if (view.phase === 'stored') return { assetId: view.assetId }
      if (view.phase === 'upload' && view.upload.phase === 'ready') {
        return { assetId: view.upload.assetId }
      }
      return null
    },
  }
  return { images: images as unknown as SessionImages, cancel }
}

describe('choosing a cover', () => {
  test('with none, the upload replaces nothing', () => {
    expect(coverAfterChoosing(null, 'up-1', imagesWith({}).images)).toEqual({
      uploadId: 'up-1',
      replaces: null,
    })
  })

  test('over a stored cover, the upload replaces it', () => {
    expect(coverAfterChoosing({ assetId: 'OLD' }, 'up-1', imagesWith({}).images)).toEqual({
      uploadId: 'up-1',
      replaces: 'OLD',
    })
  })

  test('over a replacement still uploading, that one is canceled and the stored one stays replaced', () => {
    const { images, cancel } = imagesWith({ 'up-1': uploading })
    expect(coverAfterChoosing({ uploadId: 'up-1', replaces: 'OLD' }, 'up-2', images)).toEqual({
      uploadId: 'up-2',
      replaces: 'OLD',
    })
    expect(cancel).toHaveBeenCalledWith('up-1')
  })

  test('over a ready upload, the upload replaces its asset, and the ready one is let go', () => {
    const { images, cancel } = imagesWith({ 'up-1': ready('NEW') })
    expect(coverAfterChoosing({ uploadId: 'up-1', replaces: 'OLD' }, 'up-2', images)).toEqual({
      uploadId: 'up-2',
      replaces: 'NEW',
    })
    // The session keeps a ready upload's asset on cancel, and releases its preview.
    expect(cancel.mock.calls).toEqual([['up-1']])
  })
})

describe('removing the cover', () => {
  test.for([
    ['failed', failed],
    ['still uploading', uploading],
  ] as const)('a replacement %s is canceled, and the earlier cover shows again', ([, state]) => {
    const { images, cancel } = imagesWith({ 'up-1': state })
    expect(coverAfterRemoving({ uploadId: 'up-1', replaces: 'OLD' }, images)).toEqual({
      assetId: 'OLD',
    })
    expect(cancel).toHaveBeenCalledWith('up-1')
  })

  test('a first cover that failed leaves no cover', () => {
    expect(
      coverAfterRemoving(
        { uploadId: 'up-1', replaces: null },
        imagesWith({ 'up-1': failed }).images,
      ),
    ).toBeNull()
  })

  test('a cover with no upload in flight is cleared: stored, or a ready upload, let go', () => {
    const { images, cancel } = imagesWith({ 'up-1': ready('NEW') })
    expect(coverAfterRemoving({ assetId: 'OLD' }, images)).toBeNull()
    expect(cancel).not.toHaveBeenCalled()
    expect(coverAfterRemoving({ uploadId: 'up-1', replaces: 'OLD' }, images)).toBeNull()
    expect(cancel.mock.calls).toEqual([['up-1']])
  })
})

describe('what a save writes as the cover', () => {
  test('the stored cover, until its replacement is ready; then the new one', () => {
    const cover = { uploadId: 'up-1', replaces: 'OLD' }
    expect(savedCoverId(cover, imagesWith({ 'up-1': uploading }).images)).toBe('OLD')
    expect(savedCoverId(cover, imagesWith({ 'up-1': failed }).images)).toBe('OLD')
    expect(savedCoverId(cover, imagesWith({ 'up-1': ready('NEW') }).images)).toBe('NEW')
  })

  test('nothing for no cover, a first upload not ready, or a stored cover gone', () => {
    expect(savedCoverId(null, imagesWith({}).images)).toBeNull()
    expect(
      savedCoverId({ uploadId: 'up-1', replaces: null }, imagesWith({ 'up-1': uploading }).images),
    ).toBeNull()
    expect(savedCoverId({ assetId: 'GONE' }, imagesWith({}).images)).toBeNull()
  })
})
