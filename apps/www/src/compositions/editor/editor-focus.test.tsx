import { renderHook } from '@testing-library/react'

import type { PlateEditor } from 'platejs/react'
import { expect, test, vi } from 'vitest'

import { focusEditorAt, requestEditorFocus, useEditorFocusRequests } from './editor-focus'

const START = { path: [0, 0], offset: 0 }

/** The two calls `focusEditorAt` makes, recorded */
function fakeEditor() {
  const focus = vi.fn()
  const start = vi.fn(() => START)
  const editor = { tf: { focus }, api: { start } } as unknown as PlateEditor
  return { editor, focus, start }
}

test('kept: Plate’s focus with no place, which restores the editor’s own selection', () => {
  const { editor, focus } = fakeEditor()
  focusEditorAt(editor, 'kept')
  expect(focus).toHaveBeenCalledWith()
})

test('end: the editor’s end, not the end of a selection a new editor does not have', () => {
  const { editor, focus } = fakeEditor()
  focusEditorAt(editor, 'end')
  expect(focus).toHaveBeenCalledWith({ edge: 'endEditor' })
})

test('start: the editor’s first point', () => {
  const { editor, focus, start } = fakeEditor()
  focusEditorAt(editor, 'start')
  expect(start).toHaveBeenCalledWith([])
  expect(focus).toHaveBeenCalledWith({ at: START })
})

test('a mounted editor takes the page’s request; none mounted, no one does', () => {
  const { editor, focus } = fakeEditor()
  const { unmount } = renderHook(() => {
    useEditorFocusRequests(editor)
  })
  expect(requestEditorFocus('end')).toBe(true)
  expect(focus).toHaveBeenCalledWith({ edge: 'endEditor' })

  unmount()
  expect(requestEditorFocus('kept')).toBe(false)
})
