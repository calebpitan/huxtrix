// The images of a layout live as long as the layout: strict mode's second mount still uploads on
// every surface, and the layout's unmount stops every upload and releases every preview.
import { type ReactNode, StrictMode, useEffect } from 'react'

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'

import { type PlateEditor, useEditorRef } from 'platejs/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { PostImageButton } from '@/app/create/post-composer/image-button'
import { ArticleEditor } from '@/compositions/editor/ArticleEditor'
import {
  useDraftEditorId,
  useTextEditor,
  useTextEditorProvider,
} from '@/compositions/editor/TextEditorProvider'
import { CoverChip } from '@/compositions/editor/cover-chip'
import type { DraftStore } from '@/compositions/editor/draft-store'

import { EditorTestProvider } from '../../../test/editor'
import { createTestTRPC } from '../../../test/trpc'
import { controlledTransport, imageFile, storedImage, stubPreviews } from '../../../test/uploads'
import { CreatePlateController } from '../../app/create/plate-controller'

// @platejs/math imports KaTeX's stylesheet, which Node cannot load; no test here needs math.
vi.mock('@/components/editor/plugins/math-kit', () => ({ MathKit: [] }))
vi.mock('@platejs/math', () => ({
  insertEquation: vi.fn(),
  insertInlineEquation: vi.fn(),
  getEquationHtml: vi.fn(() => ''),
}))
vi.mock('@platejs/math/react', () => ({
  useEquationElement: vi.fn(),
  useEquationInput: vi.fn(() => ({ props: {} })),
}))

let previews: ReturnType<typeof stubPreviews>
const held: { editor: PlateEditor | null; store: DraftStore | null } = { editor: null, store: null }
beforeEach(() => {
  previews = stubPreviews()
  held.editor = null
  held.store = null
})
afterEach(() => previews.restore())

function Article() {
  const { setContent } = useTextEditor()
  return <ArticleEditor onChange={setContent} />
}

function EditorHandle() {
  const editor = useEditorRef(useDraftEditorId('article'))
  const { store } = useTextEditorProvider()
  useEffect(() => {
    held.editor = editor
    held.store = store
  }, [editor, store])
  return null
}

function renderLayout(uploads: ReturnType<typeof controlledTransport>, strict: boolean) {
  const tree = (
    <EditorTestProvider
      draftId="01JF0000000000000000000000"
      // A stored cover: the first render resolves it, so the images exist before strict mode's
      // cleanup ends them.
      draft={{
        type: 'article',
        body: JSON.stringify([{ type: 'p', children: [{ text: 'Hi' }] }]),
        cover: { assetId: 'C' },
      }}
      uploads={uploads.deps}
      images={{ images: [storedImage('C')], complete: true }}
    >
      <CreatePlateController>
        <CoverChip />
        <PostImageButton />
        <Article />
        <EditorHandle />
      </CreatePlateController>
    </EditorTestProvider>
  )
  const Trpc = createTestTRPC().wrapper
  // Strict mode at the root, as Next mounts it under `next dev`.
  const wrapper = ({ children }: { children: ReactNode }) =>
    strict ? (
      <StrictMode>
        <Trpc>{children}</Trpc>
      </StrictMode>
    ) : (
      <Trpc>{children}</Trpc>
    )
  return render(tree, { wrapper })
}

/** The two pickers: the cover chip's is first, the gallery's (multiple) second */
const pickers = () => [...document.querySelectorAll<HTMLInputElement>('input[type=file]')]

test.for([
  ['under strict mode', true],
  // What strict mode does between its two mounts, done by hand: the layout's cleanup ends the
  // images every scope has already handed out, and nothing renders the scopes again.
  ["after the layout's images were ended while every surface stayed mounted", false],
] as const)('%s the cover, the gallery and the body all upload', async ([, strict]) => {
  const uploads = controlledTransport()
  renderLayout(uploads, strict)
  await waitFor(() => expect(held.store).not.toBeNull())
  if (!strict) held.store!.dispose()

  const [cover, gallery] = pickers()
  fireEvent.change(cover, { target: { files: [imageFile('cover.jpg')] } })
  await waitFor(() => expect(uploads.calls.createUpload).toHaveBeenCalledTimes(1))

  fireEvent.change(gallery, { target: { files: [imageFile('one.jpg')] } })
  await waitFor(() => expect(uploads.calls.createUpload).toHaveBeenCalledTimes(2))

  await waitFor(() => expect(held.editor).not.toBeNull())
  act(() => {
    held.editor!.tf.select({ path: [0, 0], offset: 2 })
    held.editor!.tf.insertData({
      types: ['Files'],
      files: [imageFile('body.jpg')] as unknown as FileList,
      getData: () => '',
    } as unknown as DataTransfer)
  })
  await waitFor(() => expect(uploads.calls.createUpload).toHaveBeenCalledTimes(3))
  expect(await screen.findByRole('progressbar', { name: 'Uploading image 1' })).toBeTruthy()
})

test("the layout's unmount stops every upload and releases every preview", async () => {
  const uploads = controlledTransport()
  const view = renderLayout(uploads, false)
  const [cover] = pickers()
  fireEvent.change(cover, { target: { files: [imageFile('cover.jpg')] } })
  await waitFor(() => expect(uploads.calls.put).toHaveBeenCalledTimes(1))
  expect(previews.live()).toBe(1)

  view.unmount()

  expect(uploads.calls.put.mock.calls[0]?.[2].signal.aborted).toBe(true)
  expect(previews.live()).toBe(0)
})
