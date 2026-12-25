// The composer on a body with no paragraph: the first edit puts one first, and every later edit
// goes to that same paragraph.
import { useEffect } from 'react'

import { act, render, screen } from '@testing-library/react'

import { PlateContent, type PlateEditor, useEditorRef } from 'platejs/react'
import { beforeEach, expect, test, vi } from 'vitest'

import { draftBodyNodes } from '@/compositions/editor/draft-body'

import { EditorTestProvider, readDraft } from '../../../../test/editor'
import { localPublishProblems } from '../publish/local-check'
import { PostComposerPlate } from './plate'

// @platejs/math imports KaTeX's stylesheet, which Node cannot load; nothing here uses math.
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

const held: { editor: PlateEditor | null } = { editor: null }
beforeEach(() => {
  held.editor = null
})

function EditorHandle() {
  const editor = useEditorRef()
  useEffect(() => {
    held.editor = editor
  }, [editor])
  return null
}

const img = { type: 'img', assetId: 'A', children: [{ text: '' }] }

test('a body of images only gets one paragraph first, and the next keys go into it', async () => {
  render(
    <EditorTestProvider draft={{ type: 'post', body: JSON.stringify([img]) }}>
      <PostComposerPlate>
        <PlateContent />
        <EditorHandle />
      </PostComposerPlate>
    </EditorTestProvider>,
  )
  const editor = held.editor!

  // Slate tells Plate of a change in a microtask: each key is its own change, as typing is.
  await act(async () => {
    editor.tf.select({ path: [0, 0], offset: 0 })
    editor.tf.insertText('a')
    await Promise.resolve()
  })
  for (const key of ['b', 'c']) {
    await act(async () => {
      editor.tf.insertText(key)
      await Promise.resolve()
    })
  }

  expect(draftBodyNodes(readDraft(screen.getByTestId('draft')).body)).toEqual([
    { type: 'p', children: [{ text: 'abc' }] },
    img,
  ])
})

test('an article with a heading, switched to Post and typed in, keeps the heading and is refused as a post', async () => {
  const heading = { type: 'h1', children: [{ text: 'Heading' }] }
  render(
    <EditorTestProvider
      draft={{
        type: 'post',
        body: JSON.stringify([heading, { type: 'p', children: [{ text: 'Words' }] }]),
      }}
    >
      <PostComposerPlate>
        <PlateContent />
        <EditorHandle />
      </PostComposerPlate>
    </EditorTestProvider>,
  )
  const editor = held.editor!

  await act(async () => {
    editor.tf.select({ path: [0, 0], offset: 5 })
    editor.tf.insertText('!')
    await Promise.resolve()
  })

  const draft = readDraft(screen.getByTestId('draft'))
  // The edit went to the paragraph the composer shows; nothing else of the body was dropped.
  expect(draftBodyNodes(draft.body)).toEqual([
    heading,
    { type: 'p', children: [{ text: 'Words!' }] },
  ])
  expect(
    localPublishProblems(draft, { spaces: [], spacesState: 'loading' }).map(
      (problem) => `${problem.field} ${problem.reason}`,
    ),
  ).toEqual(['body post-body-not-short'])
})
