import { renderHook } from '@testing-library/react'

import type { PlateEditor } from 'platejs/react'
import { expect, test, vi } from 'vitest'

import { focusEditorAt, requestEditorFocus, useEditorFocusRequests } from './editor-focus'

const START = { path: [0, 0], offset: 0 }

/** The calls `focusEditorAt` makes, recorded; `editable` is the editor's DOM node */
function fakeEditor(editable: HTMLElement | null = null) {
  const focus = vi.fn()
  const start = vi.fn(() => START)
  const toDOMNode = vi.fn(() => editable)
  const editor = { tf: { focus }, api: { start, toDOMNode } } as unknown as PlateEditor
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

test('F1: start scrolls the scroller holding the editor and the window to the top, now and after a frame', () => {
  const scroller = document.createElement('div')
  scroller.style.overflowY = 'auto'
  const editable = document.createElement('div')
  scroller.append(editable)
  document.body.append(scroller)
  const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined)
  const frames: FrameRequestCallback[] = []
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
    frames.push(callback)
    return frames.length
  })
  try {
    const { editor } = fakeEditor(editable)
    scroller.scrollTop = 19_604
    focusEditorAt(editor, 'start')
    expect(scroller.scrollTop).toBe(0)
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 0 })

    scroller.scrollTop = 3_239
    frames.forEach((callback) => callback(0))
    expect(scroller.scrollTop).toBe(0)
    expect(scrollTo).toHaveBeenCalledTimes(2)
  } finally {
    vi.restoreAllMocks()
    scroller.remove()
  }
})

test.for(['kept', 'end'] as const)('%s does not scroll the page', (place) => {
  const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined)
  try {
    const { editor } = fakeEditor(document.createElement('div'))
    focusEditorAt(editor, place)
    expect(scrollTo).not.toHaveBeenCalled()
  } finally {
    vi.restoreAllMocks()
  }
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

test('a request with a place the editor does not know is left alone: not taken, no focus', () => {
  const { editor, focus } = fakeEditor()
  const { unmount } = renderHook(() => {
    useEditorFocusRequests(editor)
  })
  // The page's own event (`hux:editor-focus`), with a place that is not one of the three.
  const event = new CustomEvent('hux:editor-focus', { cancelable: true, detail: 'middle' })
  window.dispatchEvent(event)

  expect(event.defaultPrevented).toBe(false)
  expect(focus).not.toHaveBeenCalled()
  unmount()
})
