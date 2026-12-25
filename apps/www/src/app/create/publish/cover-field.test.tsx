// The publish step's cover field reads the same cover as the editor's chip, through the resolver.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'

import { afterEach, beforeEach, expect, test } from 'vitest'

import { EditorTestProvider, readDraft } from '../../../../test/editor'
import { controlledTransport, imageFile, storedImage, stubPreviews } from '../../../../test/uploads'
import { PublishCoverField } from './cover-field'

let previews: ReturnType<typeof stubPreviews>
beforeEach(() => {
  previews = stubPreviews()
})
afterEach(() => previews.restore())

function renderField(options: { cover?: { assetId: string }; bodyIssue?: 'unreadable' } = {}) {
  const uploads = controlledTransport()
  render(
    <EditorTestProvider
      draftId="01JF0000000000000000000000"
      draft={{ cover: options.cover ?? null }}
      bodyIssue={options.bodyIssue}
      uploads={uploads.deps}
      images={{ images: [storedImage('OLD')], complete: true }}
    >
      <PublishCoverField />
    </EditorTestProvider>,
  )
  return uploads
}

test('a dropped image uploads with its bar, and Replace stays on hand', async () => {
  const uploads = renderField({ cover: { assetId: 'OLD' } })
  const zone = screen.getByText('16:9 works best').parentElement!
  fireEvent.drop(zone, { dataTransfer: { files: [imageFile()] } })

  await waitFor(() => expect(uploads.calls.put).toHaveBeenCalledTimes(1))
  act(() => uploads.progress(1, 0.75))
  expect(
    (await screen.findByRole('progressbar', { name: 'Uploading cover' })).getAttribute(
      'aria-valuenow',
    ),
  ).toBe('75')
  expect(screen.getByRole('button', { name: 'Replace cover' })).toBeTruthy()
})

test('Remove clears a stored cover and focuses Browse files', async () => {
  renderField({ cover: { assetId: 'OLD' } })
  fireEvent.click(screen.getByRole('button', { name: 'Remove cover' }))
  expect(readDraft(screen.getByTestId('draft')).cover).toBeNull()
  await waitFor(() => expect(document.activeElement?.textContent).toBe('Browse files'))
})

test('a draft whose body could not be opened offers no way to add a cover', () => {
  renderField({ bodyIssue: 'unreadable' })
  expect(screen.queryByRole('button', { name: /Browse files/ })).toBeNull()
  const zone = screen.getByText('16:9 works best').parentElement!
  fireEvent.drop(zone, { dataTransfer: { files: [imageFile()] } })
  expect(readDraft(screen.getByTestId('draft')).cover).toBeNull()
})
