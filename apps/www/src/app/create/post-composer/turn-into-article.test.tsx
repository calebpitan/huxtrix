// A post with a gallery, one image still uploading, turned into an article: the references are
// the last nodes, in order, and the upload goes on and resolves in the body.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'

import { afterEach, beforeEach, expect, test } from 'vitest'

import { refOfImageNode } from '@/components/editor/image-ref'
import { useImageViews } from '@/components/images/image-session'
import { useTextEditor } from '@/compositions/editor/TextEditorProvider'
import { draftBodyNodes } from '@/compositions/editor/draft-body'
import type { ImageRef } from '@/lib/uploads/images'

import { EditorTestProvider, readDraft } from '../../../../test/editor'
import { controlledTransport, imageFile, storedImage, stubPreviews } from '../../../../test/uploads'
import { PostImageButton } from './image-button'
import { TurnIntoArticle } from './turn-into-article'

let previews: ReturnType<typeof stubPreviews>
beforeEach(() => {
  previews = stubPreviews()
})
afterEach(() => previews.restore())

/** What each image node of the body resolves to, by phase */
function BodyImages() {
  const { draft } = useTextEditor()
  const nodes = draftBodyNodes(draft.body) ?? []
  const refs = nodes.flatMap((node) => {
    const ref = refOfImageNode(node)
    return ref ? [ref] : []
  }) satisfies ImageRef[]
  const views = useImageViews(refs)
  return (
    <ol data-testid="body-images">
      {views.map((view) => (
        <li
          key={view.phase === 'upload' || view.phase === 'foreign' ? view.uploadId : view.assetId}
        >
          {view.phase === 'upload' ? `upload:${view.upload.phase}` : view.phase}
        </li>
      ))}
    </ol>
  )
}

test('the gallery lands at the end of the body, in order, and its upload resolves there', async () => {
  const uploads = controlledTransport()
  const text = JSON.stringify([{ type: 'p', children: [{ text: 'A short post' }] }])
  render(
    <EditorTestProvider
      draftId="01JF0000000000000000000000"
      draft={{ type: 'post', body: text, media: [{ assetId: 'G1' }, { assetId: 'G2' }] }}
      uploads={uploads.deps}
      images={{ images: [storedImage('G1'), storedImage('G2')], complete: true }}
    >
      <PostImageButton />
      <TurnIntoArticle />
      <BodyImages />
    </EditorTestProvider>,
  )
  fireEvent.change(document.querySelector('input[type=file]')!, {
    target: { files: [imageFile()] },
  })
  await waitFor(() => expect(uploads.calls.put).toHaveBeenCalledTimes(1))

  fireEvent.click(screen.getByRole('button', { name: /Turn this into an article/ }))

  const draft = readDraft(screen.getByTestId('draft'))
  expect(draft.type).toBe('article')
  expect(draft.media).toEqual([])
  const nodes = draftBodyNodes(draft.body) ?? []
  expect(nodes[0]).toEqual({ type: 'p', children: [{ text: 'A short post' }] })
  expect(nodes.slice(1).map(refOfImageNode)).toEqual([
    { assetId: 'G1' },
    { assetId: 'G2' },
    { uploadId: expect.any(String) as string },
  ])
  expect(screen.getByTestId('body-images').textContent).toBe('storedstoredupload:uploading')

  act(() => uploads.finishPut(1))
  act(() => uploads.confirm(1))
  await waitFor(() =>
    expect(screen.getByTestId('body-images').textContent).toBe('storedstoredupload:ready'),
  )
})
