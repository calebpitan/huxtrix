// The post's gallery: images upload as tiles, each named in its controls, and Remove cancels.
import { MEDIA_LIMIT } from '@hux/content'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'

import { afterEach, beforeEach, expect, test } from 'vitest'

import { UploadCallError } from '@/lib/uploads/session'

import { EditorTestProvider, readDraft } from '../../../../test/editor'
import { controlledTransport, imageFile, storedImage, stubPreviews } from '../../../../test/uploads'
import { PostImageButton } from './image-button'
import { PostImagePreview } from './image-preview'

let previews: ReturnType<typeof stubPreviews>
beforeEach(() => {
  previews = stubPreviews()
})
afterEach(() => previews.restore())

const draftNow = () => readDraft(screen.getByTestId('draft'))

function renderGallery(media: { assetId: string }[] = []) {
  const uploads = controlledTransport()
  render(
    <EditorTestProvider
      draftId="01JF0000000000000000000000"
      draft={{ type: 'post', media }}
      uploads={uploads.deps}
      images={{ images: media.map(({ assetId }) => storedImage(assetId)), complete: true }}
    >
      <PostImageButton />
      <PostImagePreview />
    </EditorTestProvider>,
  )
  return uploads
}

function pick(count: number) {
  const input = document.querySelector<HTMLInputElement>('input[type=file]')!
  const files = Array.from({ length: count }, (_, n) => imageFile(`photo-${n + 1}.jpg`))
  fireEvent.change(input, { target: { files } })
}

test('picked images join the gallery as uploads, each with a bar named for it', async () => {
  const uploads = renderGallery([{ assetId: 'A' }])
  pick(2)

  expect(draftNow().media).toHaveLength(3)
  await waitFor(() => expect(uploads.calls.put).toHaveBeenCalledTimes(2))
  act(() => uploads.progress(1, 0.5))
  act(() => uploads.progress(2, 0.25))
  expect(
    (await screen.findByRole('progressbar', { name: 'Uploading image 2' })).getAttribute(
      'aria-valuenow',
    ),
  ).toBe('50')
  expect(
    screen.getByRole('progressbar', { name: 'Uploading image 3' }).getAttribute('aria-valuenow'),
  ).toBe('25')
})

test('Remove on an uploading image cancels it and moves focus to the next Remove', async () => {
  const uploads = renderGallery([{ assetId: 'A' }])
  pick(2)
  await waitFor(() => expect(uploads.calls.put).toHaveBeenCalledTimes(2))

  fireEvent.click(screen.getByRole('button', { name: 'Remove image 2' }))

  expect(draftNow().media).toHaveLength(2)
  expect(uploads.calls.put.mock.calls[0]?.[2].signal.aborted).toBe(true)
  await waitFor(() =>
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Remove image 2'),
  )
})

test('a failed image says why, and Retry names it', async () => {
  const uploads = renderGallery()
  pick(1)
  await waitFor(() => expect(uploads.calls.put).toHaveBeenCalledTimes(1))
  act(() => uploads.finishPut(1))
  act(() =>
    uploads.refuse(
      1,
      new UploadCallError({ kind: 'refused', reason: 'storage-unavailable', status: 503 }),
    ),
  )
  await screen.findByText("Image uploads aren't available right now.")
  expect(screen.getByRole('button', { name: 'Retry image 1' })).toBeTruthy()
})

test(`past ${MEDIA_LIMIT} images, the rest are not added, and the note says how many`, () => {
  renderGallery()
  pick(MEDIA_LIMIT + 2)
  expect(draftNow().media).toHaveLength(MEDIA_LIMIT)
  expect(
    screen.getByText(`A post holds up to ${MEDIA_LIMIT} images. 2 weren't added.`),
  ).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Image limit reached' })).toHaveProperty(
    'disabled',
    true,
  )
})
