import { useEffect } from 'react'

import type { PlateEditor } from 'platejs/react'

/**
 * Where a page asks its editor to put the caret as it takes focus back (#72, after a conflict's
 * choice):
 * - `kept`: where it was. The text is this device's, the author was typing in it, and Slate keeps
 *   its selection through a blur, whatever was selected in the dialog meanwhile.
 * - `end`: after the text (a short post replaced by the saved copy: what is typed next follows it).
 * - `start`: at the top (an article replaced by the saved copy), with the page scrolled there.
 */
export type EditorFocusPlace = 'kept' | 'start' | 'end'

const EDITOR_FOCUS = 'hux:editor-focus'

/** Asks the page's editor to take focus at `place`; answers whether an editor took it. */
export function requestEditorFocus(place: EditorFocusPlace): boolean {
  const event = new CustomEvent<EditorFocusPlace>(EDITOR_FOCUS, { cancelable: true, detail: place })
  window.dispatchEvent(event)
  return event.defaultPrevented
}

/**
 * Focuses `editor` at `place`. Plate's `focus` restores the editor's own selection, without
 * scrolling, when it is given no place. `edge: 'end'` would be the end of the selection (a new
 * editor has none): the editor's end is `endEditor`. Its `startEditor` lands at the end too, so the
 * start is given as a point.
 */
export function focusEditorAt(editor: PlateEditor, place: EditorFocusPlace) {
  if (place === 'end') editor.tf.focus({ edge: 'endEditor' })
  else if (place === 'start') {
    editor.tf.focus({ at: editor.api.start([]) })
    // Plate focuses without scrolling: the page goes to the top too, so the caret is in view.
    // Again after a frame, past any scroll the editor's own selection handling makes.
    const editable = editableOf(editor)
    scrollToTop(editable)
    requestAnimationFrame(() => scrollToTop(editable))
  } else editor.tf.focus()
}

function editableOf(editor: PlateEditor): HTMLElement | null {
  try {
    return editor.api.toDOMNode(editor) ?? null
  } catch {
    // Not mounted: there is nothing to scroll to.
    return null
  }
}

/**
 * Scrolls each element that scrolls the editable (an inner scroller below `lg`) and the window
 * (from `lg`) to its top.
 */
function scrollToTop(editable: HTMLElement | null) {
  if (!editable) return
  for (let node = editable.parentElement; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node)
    if (overflowY === 'auto' || overflowY === 'scroll') node.scrollTop = 0
  }
  window.scrollTo({ top: 0 })
}

/** Lets the page focus this editor through `requestEditorFocus`, while it is mounted. */
export function useEditorFocusRequests(editor: PlateEditor) {
  useEffect(() => {
    const handleFocusRequest = (event: Event) => {
      if (!(event instanceof CustomEvent)) return
      const place: unknown = event.detail
      if (place !== 'kept' && place !== 'start' && place !== 'end') return
      event.preventDefault()
      focusEditorAt(editor, place)
    }
    window.addEventListener(EDITOR_FOCUS, handleFocusRequest)
    return () => {
      window.removeEventListener(EDITOR_FOCUS, handleFocusRequest)
    }
  }, [editor])
}
