// The cover chip in the editor: an upload's progress and outcome, Remove, and when it is offered.
import { IMAGE_TYPES } from '@hux/content'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'

import { afterEach, beforeEach, describe, expect, test } from 'vitest'

import { UploadCallError } from '@/lib/uploads/session'

import { EditorTestProvider, readDraft } from '../../../test/editor'
import { controlledTransport, imageFile, storedImage, stubPreviews } from '../../../test/uploads'
import type { Draft } from './TextEditorProvider'
import { CoverChip } from './cover-chip'

let previews: ReturnType<typeof stubPreviews>
beforeEach(() => {
  previews = stubPreviews()
})
afterEach(() => previews.restore())

const draftNow = () => readDraft(screen.getByTestId('draft'))

function renderChip(
  options: {
    draft?: Partial<Draft>
    listed?: string[] | null
    revision?: number
    bodyIssue?: 'unreadable'
  } = {},
) {
  const uploads = controlledTransport()
  const listed = options.listed === undefined ? [] : options.listed
  render(
    <EditorTestProvider
      draftId="01JF0000000000000000000000"
      draft={options.draft ?? {}}
      revision={options.revision}
      bodyIssue={options.bodyIssue}
      uploads={uploads.deps}
      images={listed === null ? null : { images: listed.map(storedImage), complete: true }}
    >
      <CoverChip />
    </EditorTestProvider>,
  )
  return uploads
}

function choose(file = imageFile()) {
  const input = document.querySelector<HTMLInputElement>('input[type=file]')!
  fireEvent.change(input, { target: { files: [file] } })
}

const refused = (reason: string) => new UploadCallError({ kind: 'refused', reason, status: 422 })

test('the picker offers the types the server takes', () => {
  renderChip()
  expect(document.querySelector('input[type=file]')?.getAttribute('accept')).toBe(
    IMAGE_TYPES.join(','),
  )
})

test('a cover uploads: a bar with its value, then processing with none, then the image', async () => {
  const uploads = renderChip()
  choose()

  await waitFor(() => expect(uploads.calls.put).toHaveBeenCalledTimes(1))
  act(() => uploads.progress(1, 0.4))
  const bar = await screen.findByRole('progressbar', { name: 'Uploading cover' })
  expect(bar.getAttribute('aria-valuenow')).toBe('40')

  act(() => uploads.finishPut(1))
  const processing = await screen.findByRole('progressbar', { name: 'Processing cover' })
  expect(processing.hasAttribute('aria-valuenow')).toBe(false)

  act(() => uploads.confirm(1))
  await waitFor(() =>
    expect(document.querySelector('img')?.getAttribute('src')).toBe(
      'https://images.test/i/asset-1.webp',
    ),
  )
  expect(screen.queryByRole('progressbar')).toBeNull()
  expect(draftNow().cover).toMatchObject({ replaces: null })
  expect('uploadId' in (draftNow().cover ?? {})).toBe(true)
})

test('a refused file says why once, offers no Retry, and Remove clears it and keeps focus', async () => {
  const uploads = renderChip()
  choose()
  await waitFor(() => expect(uploads.calls.put).toHaveBeenCalledTimes(1))
  act(() => uploads.finishPut(1))
  act(() => uploads.refuse(1, refused('asset-not-an-image')))

  // Said in a polite live region, which appears once with the failure
  const line = await screen.findByText(/isn't a JPEG, PNG/)
  expect(line.getAttribute('role')).toBe('status')
  expect(screen.queryByRole('button', { name: 'Retry cover' })).toBeNull()

  fireEvent.click(screen.getByRole('button', { name: 'Remove cover' }))
  expect(draftNow().cover).toBeNull()
  expect(document.activeElement?.textContent).toContain('Add cover')
})

test('a failed replacement removed brings the earlier cover back', async () => {
  const uploads = renderChip({ draft: { cover: { assetId: 'OLD' } }, listed: ['OLD'] })
  expect(document.querySelector('img')?.getAttribute('src')).toBe('https://images.test/i/OLD.webp')

  choose()
  await waitFor(() => expect(uploads.calls.put).toHaveBeenCalledTimes(1))
  act(() => uploads.finishPut(1))
  act(() => uploads.refuse(1, refused('storage-unavailable')))
  await screen.findByRole('button', { name: 'Retry cover' })
  expect(draftNow().cover).toMatchObject({ replaces: 'OLD' })

  fireEvent.click(screen.getByRole('button', { name: 'Remove cover' }))

  expect(draftNow().cover).toEqual({ assetId: 'OLD' })
  expect(document.querySelector('img')?.getAttribute('src')).toBe('https://images.test/i/OLD.webp')
})

test('Retry after a failure that can pass sends the image again', async () => {
  const uploads = renderChip()
  choose()
  await waitFor(() => expect(uploads.calls.put).toHaveBeenCalledTimes(1))
  act(() => uploads.finishPut(1))
  act(() => uploads.refuse(1, refused('storage-unavailable')))

  fireEvent.click(await screen.findByRole('button', { name: 'Retry cover' }))

  await waitFor(() => expect(uploads.calls.confirm).toHaveBeenCalledTimes(2))
})

describe('when the chip offers nothing', () => {
  test('a draft whose body could not be opened shows no add control', () => {
    renderChip({ bodyIssue: 'unreadable' })
    expect(screen.queryByText('Add cover')).toBeNull()
  })

  test('a stored cover the listing cannot vouch for shows, without Remove', () => {
    renderChip({ draft: { cover: { assetId: 'MAYBE' } }, listed: null })
    expect(screen.getByText("This image can't be shown right now.")).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Remove cover' })).toBeNull()
  })

  test('a stored cover the complete listing lacks is gone, and Remove clears it', () => {
    renderChip({ draft: { cover: { assetId: 'GONE' } }, listed: [] })
    expect(screen.getByText('This image is no longer available.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Remove cover' }))
    expect(draftNow().cover).toBeNull()
  })
})

test('a draft the server does not hold yet waits to be saved, and sends nothing', async () => {
  const uploads = renderChip({ revision: 0 })
  choose()
  await screen.findByText('Save the draft, then retry to upload this image.')
  expect(uploads.calls.createUpload).not.toHaveBeenCalled()
})

test('the preview is released once the uploaded image has drawn', async () => {
  const uploads = renderChip()
  choose()
  await waitFor(() => expect(uploads.calls.put).toHaveBeenCalledTimes(1))
  expect(previews.live()).toBe(1)
  act(() => uploads.finishPut(1))
  act(() => uploads.confirm(1))
  await waitFor(() =>
    expect(document.querySelector('img')?.getAttribute('src')).toContain('images.test'),
  )
  fireEvent.load(document.querySelector('img')!)
  expect(previews.live()).toBe(0)
})
