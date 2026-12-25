// The composer on a body with no paragraph: the first edit puts one first, and every later edit
// goes to that same paragraph.
import { useEffect } from 'react'

import { act, render, screen } from '@testing-library/react'

import { PlateContent, type PlateEditor, useEditorRef } from 'platejs/react'
import { beforeEach, expect, test } from 'vitest'

import { EditorTestProvider, readDraft } from '../../../../test/editor'
import { PostComposerPlate } from './plate'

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

  expect(JSON.parse(readDraft(screen.getByTestId('draft')).body)).toEqual([
    { type: 'p', children: [{ text: 'abc' }] },
    img,
  ])
})
