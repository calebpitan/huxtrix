// The image live region: what reaches it, and when. Each failure, actionable wait, cancel and note
// is said as it happens, every time it happens; what a surface showed when it mounted is not.
import { render } from '@testing-library/react'

import { beforeEach, expect, test, vi } from 'vitest'

import type { ImageRef, ImageView } from '@/lib/uploads/images'
import type { UploadState } from '@/lib/uploads/session'

import { type AnnouncedImage, ImageAnnouncer } from './ImageAnnouncer'

const shown = new Map<string, UploadState>()
const keyOf = (ref: ImageRef) => ('uploadId' in ref ? `u:${ref.uploadId}` : `a:${ref.assetId}`)

vi.mock('@/components/images/image-session', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useImageViews: (refs: readonly ImageRef[]): ImageView[] =>
    refs.map((ref) => {
      const upload = shown.get(keyOf(ref))
      return 'uploadId' in ref && upload
        ? { phase: 'upload', uploadId: ref.uploadId, upload }
        : { phase: 'foreign', uploadId: 'uploadId' in ref ? ref.uploadId : ref.assetId }
    }),
}))

beforeEach(() => shown.clear())

const uploading: UploadState = { phase: 'uploading', preview: null, progress: 10 }
const failed = (message: string): UploadState => ({
  phase: 'failed',
  preview: null,
  reason: 'storage-unavailable',
  message,
  retryable: true,
})
const waiting = (message: string) =>
  ({ phase: 'waiting-for-draft', preview: null, wait: { kind: 'offline' }, message }) as UploadState

const set = (uploadId: string, state: UploadState) => shown.set(`u:${uploadId}`, state)
const images = (...ids: string[]): AnnouncedImage[] =>
  ids.map((uploadId, index) => ({ ref: { uploadId }, name: `Image ${index + 1}` }))

/** Renders the region and records every text it passes through, in order */
function renderRegion(list: AnnouncedImage[], note: string | null = null) {
  const view = render(<ImageAnnouncer images={list} note={note} />)
  const region = document.querySelector('p[role="status"]')!
  const heard: string[] = []
  const observer = new MutationObserver(() => heard.push(region.textContent ?? ''))
  observer.observe(region, { childList: true, characterData: true, subtree: true })
  const update = async (nextNote: string | null = note) => {
    view.rerender(<ImageAnnouncer images={list} note={nextNote} />)
    await Promise.resolve()
  }
  return { region, heard, update, stop: () => observer.disconnect() }
}

test('what the images and the note show at mount is not said', async () => {
  set('a', failed('The upload failed.'))
  const region = renderRegion(images('a'), "Images from links can't be added.")
  await region.update()
  expect(region.region.textContent).toBe('')
  expect(region.heard).toEqual([])
  region.stop()
})

test('a failure after Retry is said again: the region passes through empty', async () => {
  set('a', uploading)
  const region = renderRegion(images('a'))

  set('a', failed('The upload failed.'))
  await region.update()
  set('a', uploading)
  await region.update()
  set('a', failed('The upload failed.'))
  await region.update()

  expect(region.heard).toEqual(['Image 1: The upload failed.', '', 'Image 1: The upload failed.'])
  region.stop()
})

test('a wait the author can act on is said', async () => {
  set('a', { phase: 'checking', preview: null })
  const region = renderRegion(images('a'))
  set('a', waiting('Waiting for a connection to save the draft.'))
  await region.update()
  expect(region.region.textContent).toBe('Image 1: Waiting for a connection to save the draft.')
  region.stop()
})

test('two images that fail in one render are both said, each by its name', async () => {
  set('a', uploading)
  set('b', uploading)
  const region = renderRegion(images('a', 'b'))
  set('a', failed('The upload failed.'))
  set('b', failed("This file isn't an image."))
  await region.update()
  expect(region.region.textContent).toBe(
    "Image 1: The upload failed. Image 2: This file isn't an image.",
  )
  region.stop()
})

test('a note shown again after it cleared is said again', async () => {
  const note = "Images from links can't be added."
  const region = renderRegion([])
  await region.update(note)
  await region.update(null)
  await region.update(note)
  expect(region.heard).toEqual([note, '', note])
  region.stop()
})

test('an image that had failed at mount is not said when another fails later', async () => {
  set('a', failed('The first upload failed.'))
  set('b', uploading)
  const region = renderRegion(images('a', 'b'))

  set('b', failed('The second upload failed.'))
  await region.update()

  expect(region.heard).toEqual(['Image 2: The second upload failed.'])
  region.stop()
})

test('only the lines that changed are said: five failures stay quiet when a sixth comes', async () => {
  const ids = ['a', 'b', 'c', 'd', 'e', 'f']
  for (const id of ids) set(id, uploading)
  const region = renderRegion(images(...ids))
  for (const id of ids.slice(0, 5)) {
    set(id, failed(`Upload ${id} failed.`))
    await region.update()
  }

  set('f', failed('Upload f failed.'))
  await region.update()

  expect(region.region.textContent).toBe('Image 6: Upload f failed.')
  region.stop()
})

test('two nodes of one image keep their own lines: a copy that appears is said by its name', async () => {
  // A copied image node: the same upload, shown twice on the surface.
  set('a', failed('The upload failed.'))
  const once: AnnouncedImage[] = [{ ref: { uploadId: 'a' }, name: 'Image 1' }]
  const twice: AnnouncedImage[] = [...once, { ref: { uploadId: 'a' }, name: 'Image 2' }]
  const view = render(<ImageAnnouncer images={once} />)
  const region = document.querySelector('p[role="status"]')!

  view.rerender(<ImageAnnouncer images={twice} />)
  await Promise.resolve()

  // The first node's line was there at mount; the second node's is its own, and new.
  expect(region.textContent).toBe('Image 2: The upload failed.')
})
