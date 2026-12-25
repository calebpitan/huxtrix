// The article's images, in the real editor under a real session: each node draws what its
// reference resolves to, a node with only an address is never loaded, and removing the last node
// of an upload cancels it; undo brings it back canceled, with Retry.
import { useEffect } from 'react'

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'

import type { Value } from 'platejs'
import { type PlateEditor, useEditorRef } from 'platejs/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { ArticleEditor } from '@/compositions/editor/ArticleEditor'
import { useDraftEditorId, useTextEditor } from '@/compositions/editor/TextEditorProvider'

import { EditorTestProvider, readDraft } from '../../../test/editor'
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
beforeEach(() => {
  previews = stubPreviews()
})
afterEach(() => previews.restore())

const p = (text: string) => ({ type: 'p', children: [{ text }] })
const held: { editor: PlateEditor | null } = { editor: null }

/** The editor as /create mounts it: its edits reach the draft */
function Article() {
  const { setContent } = useTextEditor()
  return <ArticleEditor onChange={setContent} />
}

function EditorHandle() {
  const editor = useEditorRef(useDraftEditorId('article'))
  useEffect(() => {
    held.editor = editor
  }, [editor])
  return null
}

function renderArticle(body: Value, uploads = controlledTransport()) {
  render(
    <EditorTestProvider
      draftId="01JF0000000000000000000000"
      draft={{ type: 'article', body: JSON.stringify(body) }}
      uploads={uploads.deps}
      images={{ images: [storedImage('A')], complete: true }}
    >
      <CreatePlateController>
        <Article />
        <EditorHandle />
      </CreatePlateController>
    </EditorTestProvider>,
    // The space chip asks for space.list; it is never answered, which no test here needs.
    { wrapper: createTestTRPC().wrapper },
  )
  return uploads
}

const editor = () => {
  if (!held.editor) throw new Error('no editor')
  return held.editor
}

test('a stored image draws from the listing; a node with only an address is never loaded', async () => {
  renderArticle([
    p('Hi'),
    { type: 'img', assetId: 'A', children: [{ text: '' }] },
    p('between'),
    { type: 'img', url: 'https://elsewhere.test/a.png', children: [{ text: '' }] },
  ] as Value)

  await screen.findByText("This image isn't uploaded and won't be kept.")
  const sources = [...document.querySelectorAll('img')].map((img) => img.getAttribute('src'))
  expect(sources).toContain(storedImage('A').url)
  expect(sources.join(' ')).not.toMatch(/elsewhere\.test/)

  const removes = screen.getAllByRole('button', { name: 'Remove image' })
  expect(removes).toHaveLength(2)
  fireEvent.click(removes[1])

  await waitFor(() =>
    expect(readDraft(screen.getByTestId('draft')).body).not.toMatch(/elsewhere\.test/),
  )
  expect(screen.queryByText("This image isn't uploaded and won't be kept.")).toBeNull()
})

test('a pasted file uploads in place; removing its node cancels it; undo shows it canceled, with Retry', async () => {
  const uploads = renderArticle([p('Hi')] as Value)
  await waitFor(() => expect(held.editor).not.toBeNull())

  act(() => {
    editor().tf.select({ path: [0, 0], offset: 2 })
    editor().tf.insertData({
      types: ['Files'],
      files: [imageFile()] as unknown as FileList,
      getData: () => '',
    } as unknown as DataTransfer)
  })

  const bar = await screen.findByRole('progressbar', { name: 'Uploading image' })
  expect(bar).toBeTruthy()
  await waitFor(() => expect(uploads.calls.put).toHaveBeenCalledTimes(1))
  const body = readDraft(screen.getByTestId('draft')).body
  expect(body).toMatch(/"uploadId"/)
  expect(body).not.toMatch(/url/)

  fireEvent.click(screen.getByRole('button', { name: 'Remove image' }))
  await waitFor(() => expect(screen.queryByRole('progressbar')).toBeNull())

  act(() => editor().undo())

  const status = await screen.findByText('Upload canceled.')
  expect(status.getAttribute('role')).toBe('status')
  const frame = status.closest<HTMLElement>('[data-slate-node="element"]')!
  expect(within(frame).getByRole('button', { name: 'Retry image' })).toBeTruthy()
  // A canceled upload's preview is gone: the frame stays, empty.
  expect(frame.querySelector('img')).toBeNull()
})

test('a pasted fragment keeps the reference and never loads the address it carried', async () => {
  renderArticle([p('Hi')] as Value)
  await waitFor(() => expect(held.editor).not.toBeNull())

  act(() => {
    editor().tf.select({ path: [0, 0], offset: 2 })
    editor().tf.insertFragment([
      { type: 'img', assetId: 'A', url: 'https://elsewhere.test/a.png', children: [{ text: '' }] },
    ] as Value)
  })

  await waitFor(() =>
    expect([...document.querySelectorAll('img')].map((img) => img.getAttribute('src'))).toContain(
      storedImage('A').url,
    ),
  )
  expect(document.body.innerHTML).not.toMatch(/elsewhere\.test/)
  expect(readDraft(screen.getByTestId('draft')).body).not.toMatch(/elsewhere\.test/)
})
