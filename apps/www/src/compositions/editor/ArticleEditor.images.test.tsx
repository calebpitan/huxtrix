// The article's images, in the real editor under a real session: each node draws what its
// reference resolves to, a node with only an address is never loaded, and removing the last node
// of an upload cancels it; undo brings it back canceled, with Retry.
import { useEffect } from 'react'

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'

import type { Value } from 'platejs'
import { type PlateEditor, useEditorRef } from 'platejs/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { PASTE_NOTE_MS } from '@/components/editor/ArticleImageNotes'
import { imagePlaceWalks } from '@/components/editor/image-run'
import { ArticleEditor } from '@/compositions/editor/ArticleEditor'
import { useDraftEditorId, useTextEditor } from '@/compositions/editor/TextEditorProvider'
import { UploadCallError } from '@/lib/uploads/session'

import { EditorTestProvider, readDraft } from '../../../test/editor'
import { createTestTRPC } from '../../../test/trpc'
import {
  announcements,
  controlledTransport,
  imageFile,
  storedImage,
  stubElementSize,
  stubPreviews,
} from '../../../test/uploads'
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
const held: { editor: PlateEditor | null } = { editor: null }
beforeEach(() => {
  previews = stubPreviews()
  held.editor = null
})
afterEach(() => previews.restore())

const p = (text: string) => ({ type: 'p', children: [{ text }] })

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

  // Each image goes by its place among the body's images, as the announcer says it.
  expect(screen.getByRole('button', { name: 'Remove image 1' })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Remove image 2' }))

  await waitFor(() => expect(bodyNow()).not.toMatch(/elsewhere\.test/))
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

  const bar = await screen.findByRole('progressbar', { name: 'Uploading image 1' })
  expect(bar).toBeTruthy()
  await waitFor(() => expect(uploads.calls.put).toHaveBeenCalledTimes(1))
  const body = bodyNow()
  expect(body).toMatch(/"uploadId"/)
  expect(body).not.toMatch(/url/)

  fireEvent.click(screen.getByRole('button', { name: 'Remove image 1' }))
  await waitFor(() => expect(screen.queryByRole('progressbar')).toBeNull())

  act(() => editor().undo())

  const status = await screen.findByText('Upload canceled.', { selector: 'p:not([role])' })
  expect(announcements()).toContain('Image 1: Upload canceled.')
  const frame = status.closest<HTMLElement>('[data-slate-node="element"]')!
  expect(within(frame).getByRole('button', { name: 'Retry image 1' })).toBeTruthy()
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
  expect(bodyNow()).not.toMatch(/elsewhere\.test/)
})

/** Pastes one image file at the end of the first paragraph, once the editor is there */
async function pasteImage() {
  await waitFor(() => expect(held.editor).not.toBeNull())
  act(() => {
    editor().tf.select({ path: [0, 0], offset: 2 })
    editor().tf.insertData({
      types: ['Files'],
      files: [imageFile()] as unknown as FileList,
      getData: () => '',
    } as unknown as DataTransfer)
  })
}

const refusal = (reason: string, status = 422) =>
  new UploadCallError({ kind: 'refused', reason, status })

/** The draft's body as JSON, whichever form the draft holds it in */
const bodyNow = () => JSON.stringify(readDraft(screen.getByTestId('draft')).body)

describe('a file refused for good stays refused, whatever leaves and returns', () => {
  async function refusedImage() {
    const uploads = renderArticle([p('Hi')] as Value)
    await pasteImage()
    await waitFor(() => expect(uploads.calls.put).toHaveBeenCalledTimes(1))
    act(() => uploads.finishPut(1))
    act(() => uploads.refuse(1, refusal('asset-too-many-pixels')))
    await screen.findByText(/pixels/, { selector: 'p:not([role])' })
    expect(screen.queryByRole('button', { name: 'Retry image 1' })).toBeNull()
    return uploads
  }

  test('Remove, then Undo: the failure is back, with Remove and no Retry', async () => {
    const uploads = await refusedImage()
    fireEvent.click(screen.getByRole('button', { name: 'Remove image 1' }))
    await waitFor(() => expect(bodyNow()).not.toMatch(/uploadId/))

    act(() => editor().undo())

    await screen.findByText(/pixels/, { selector: 'p:not([role])' })
    expect(screen.queryByText('Upload canceled.')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Retry image 1' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Remove image 1' })).toBeTruthy()
    expect(uploads.calls.confirm).toHaveBeenCalledTimes(1)
  })

  test('cut, then paste: the failure is back, with no Retry', async () => {
    const uploads = await refusedImage()
    const node = editor().children.find((child) => child.type === 'img')!
    act(() => editor().tf.removeNodes({ at: [editor().children.indexOf(node)] }))
    await waitFor(() => expect(bodyNow()).not.toMatch(/uploadId/))

    act(() => {
      editor().tf.select({ path: [0, 0], offset: 2 })
      editor().tf.insertFragment([node] as Value)
    })

    await screen.findByText(/pixels/, { selector: 'p:not([role])' })
    expect(screen.queryByRole('button', { name: 'Retry image 1' })).toBeNull()
    expect(uploads.calls.confirm).toHaveBeenCalledTimes(1)
  })
})

describe('a ready image lets its preview go', () => {
  async function readyImage() {
    const uploads = renderArticle([p('Hi')] as Value)
    await pasteImage()
    await waitFor(() => expect(uploads.calls.put).toHaveBeenCalledTimes(1))
    act(() => uploads.finishPut(1))
    act(() => uploads.confirm(1))
    await waitFor(() =>
      expect(document.querySelector('img')?.getAttribute('src')).toBe(storedImage('asset-1').url),
    )
    expect(previews.live()).toBe(1)
  }

  test('when its stored image draws', async () => {
    await readyImage()
    fireEvent.load(document.querySelector('img')!)
    expect(previews.live()).toBe(0)
  })

  test('when its stored image fails to load', async () => {
    await readyImage()
    fireEvent.error(document.querySelector('img')!)
    expect(previews.live()).toBe(0)
  })

  test('when it is removed before it drew', async () => {
    await readyImage()
    fireEvent.click(screen.getByRole('button', { name: 'Remove image 1' }))
    await waitFor(() => expect(bodyNow()).not.toMatch(/uploadId/))
    expect(previews.live()).toBe(0)
  })
})

test("a failure is said with the image's place among the body's images", async () => {
  const uploads = renderArticle([
    p('Hi'),
    { type: 'img', assetId: 'A', children: [{ text: '' }] },
    p('after'),
  ] as Value)
  await waitFor(() => expect(held.editor).not.toBeNull())
  act(() => {
    editor().tf.select({ path: [2, 0], offset: 5 })
    editor().tf.insertData({
      types: ['Files'],
      files: [imageFile()] as unknown as FileList,
      getData: () => '',
    } as unknown as DataTransfer)
  })
  await waitFor(() => expect(uploads.calls.put).toHaveBeenCalledTimes(1))
  act(() => uploads.finishPut(1))
  act(() => uploads.refuse(1, refusal('storage-unavailable', 503)))

  // The button goes by the place the announcement says: "Retry image 2".
  await screen.findByRole('button', { name: 'Retry image 2' })
  expect(screen.getByRole('button', { name: 'Remove image 2' })).toBeTruthy()
  expect(announcements()).toContainEqual(expect.stringMatching(/^Image 2: /))
  expect(announcements().join('\n')).not.toMatch(/^Image 1: /m)
})

test('Retry keeps focus with the image, on its Remove', async () => {
  const uploads = renderArticle([p('Hi')] as Value)
  await pasteImage()
  await waitFor(() => expect(uploads.calls.put).toHaveBeenCalledTimes(1))
  act(() => uploads.finishPut(1))
  act(() => uploads.refuse(1, refusal('storage-unavailable', 503)))

  fireEvent.click(await screen.findByRole('button', { name: 'Retry image 1' }))

  expect(document.activeElement?.getAttribute('aria-label')).toBe('Remove image 1')
})

test("a paste's note is said, then clears after a few seconds", async () => {
  renderArticle([p('Hi')] as Value)
  await waitFor(() => expect(held.editor).not.toBeNull())
  vi.useFakeTimers()
  try {
    act(() => {
      editor().tf.select({ path: [0, 0], offset: 2 })
      editor().tf.insertData({
        types: ['text/html', 'text/plain'],
        files: [] as unknown as FileList,
        getData: (type: string) =>
          type === 'text/html' ? '<p>Look <img src="https://elsewhere.test/a.png"></p>' : 'Look',
      } as unknown as DataTransfer)
    })
    const note = "Images from links can't be added. Upload the file instead."
    const line = screen.getByText(note, { selector: 'p:not([role])' })
    // Pinned to the bottom of the window, wherever the caret is: not under the writing, where a
    // long article keeps it out of sight. It is not a second live region.
    expect(line.className.split(' ')).toEqual(expect.arrayContaining(['fixed', 'bottom-6']))
    expect(line.closest('[data-slate-editor]')).toBeNull()
    expect(line.closest('[aria-live]')).toBeNull()
    expect(announcements()).toContain(note)

    act(() => {
      vi.advanceTimersByTime(PASTE_NOTE_MS)
    })

    expect(screen.queryByText(note, { selector: 'p:not([role])' })).toBeNull()
  } finally {
    vi.useRealTimers()
  }
})

test('the same image twice in a run is drawn twice, each with its own key', async () => {
  const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined)
  const restoreSize = stubElementSize()
  try {
    renderArticle([
      p('Hi'),
      { type: 'img', assetId: 'A', children: [{ text: '' }] },
      { type: 'img', assetId: 'A', children: [{ text: '' }] },
    ] as Value)
    await waitFor(() =>
      expect(
        [...document.querySelectorAll('img')].filter(
          (img) => img.getAttribute('src') === storedImage('A').url,
        ),
      ).toHaveLength(2),
    )
    const keyWarnings = errors.mock.calls.filter((call) => String(call[0]).includes('same key'))
    expect(keyWarnings).toEqual([])
  } finally {
    restoreSize()
    errors.mockRestore()
  }
})

test("the images' places are found in one walk of a value, however many images it holds", async () => {
  const body: unknown[] = [p('Hi')]
  for (let index = 0; index < 30; index++) {
    body.push({ type: 'img', assetId: 'A', children: [{ text: '' }] }, p(`after ${index}`))
  }
  renderArticle(body as Value)
  await screen.findByRole('button', { name: 'Remove image 30' })

  const before = imagePlaceWalks.count
  await act(async () => {
    editor().tf.select({ path: [0, 0], offset: 2 })
    editor().tf.insertText('!')
    await Promise.resolve()
  })

  // Thirty image elements render again for the new value; the document is walked once.
  expect(imagePlaceWalks.count - before).toBe(1)
  expect(screen.getByRole('button', { name: 'Remove image 30' })).toBeTruthy()
})
