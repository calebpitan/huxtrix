// The toolbar's insert menu and Turn into, chosen with the mouse, as the article screen draws
// them: where focus is once the menu has gone.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'

import { type Value } from 'platejs'
import { Plate, PlateContent, type PlateEditor, createPlateEditor } from 'platejs/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { InsertToolbarButton } from '@/components/ui/insert-toolbar-classic-button'
import { Toolbar } from '@/components/ui/toolbar'
import { TooltipProvider } from '@/components/ui/tooltip'
import { TurnIntoToolbarButton } from '@/components/ui/turn-into-toolbar-classic-button'
import { ArticleEditorKit } from '@/compositions/editor/ArticleEditor'

// @platejs/math imports KaTeX's stylesheet, which Node cannot load. The equation plugins are
// stood in for with plain ones of the same keys, and the inserts do what the package's do, so the
// app's own equation elements and their popovers are drawn. No formula is rendered.
vi.mock('@platejs/math', () => ({
  insertEquation: (editor: PlateEditor, options?: { select?: boolean }) => {
    editor.tf.insertNodes(
      { type: 'equation', texExpression: '', children: [{ text: '' }] },
      options,
    )
  },
  insertInlineEquation: (
    editor: PlateEditor,
    texExpression: string,
    options?: { select?: boolean },
  ) => {
    editor.tf.insertNodes(
      { type: 'inline_equation', texExpression, children: [{ text: '' }] },
      options,
    )
  },
  getEquationHtml: () => '',
}))
vi.mock('@platejs/math/react', async () => {
  const { createPlatePlugin } = await import('platejs/react')
  return {
    EquationPlugin: createPlatePlugin({
      key: 'equation',
      node: { isElement: true, isVoid: true },
    }),
    InlineEquationPlugin: createPlatePlugin({
      key: 'inline_equation',
      node: { isElement: true, isInline: true, isVoid: true },
    }),
    useEquationElement: () => undefined,
    useEquationInput: () => ({ props: {} }),
  }
})

// jsdom has no layout. The link box and the popovers place themselves at a rectangle.
if (!('getBoundingClientRect' in Range.prototype)) {
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', { value: () => new DOMRect() })
}
if (!('getClientRects' in Range.prototype)) {
  Object.defineProperty(Range.prototype, 'getClientRects', { value: () => [] })
}

const paragraph = (value = '') => ({ type: 'p', children: [{ text: value }] })

describe('the toolbar menus give the editor focus back', () => {
  // jsdom runs no CSS, so a closing menu would unmount at once. A browser keeps it on screen while
  // it shrinks away, and that is when focus goes astray. The menu content reports an exit
  // animation once it closes, so Radix keeps it mounted until the test ends the animation.
  beforeEach(() => {
    const computed = window.getComputedStyle.bind(window)
    vi.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudo) => {
      const styles = computed(element, pseudo)
      if (!(element instanceof HTMLElement) || element.dataset.slot !== 'dropdown-menu-content') {
        return styles
      }
      return new Proxy(styles, {
        get: (target, key) => {
          if (key === 'animationName') return element.dataset.state === 'closed' ? 'exit' : 'enter'
          const value: unknown = Reflect.get(target, key, target)
          if (typeof value !== 'function') return value
          const method: unknown = value.bind(target)
          return method
        },
      })
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  /** Waits out the browser's short timers: a focus retry, and focus on a closed menu's unmount. */
  async function settle() {
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
  }

  /** The article editor with the toolbar's two menus, as the article screen draws them. */
  function mountWithToolbar(value: Value): PlateEditor {
    const editor = createPlateEditor({ plugins: ArticleEditorKit, value })
    render(
      <Plate editor={editor}>
        <TooltipProvider>
          <Toolbar>
            <InsertToolbarButton />
            <TurnIntoToolbarButton />
          </Toolbar>
        </TooltipProvider>
        {/* jsdom focuses a contenteditable only when it has a tab index, as a browser always does. */}
        <PlateContent data-testid="article-body" tabIndex={0} />
      </Plate>,
    )
    act(() => {
      editor.tf.focus()
      editor.tf.select(editor.api.end([0]))
    })
    return editor
  }

  /**
   * Opens the toolbar menu `which` and chooses `label`. While the menu shrinks away its content
   * takes focus, as Radix does when the pointer leaves an entry, and then the menu unmounts.
   */
  async function choose(editor: PlateEditor, which: 'insert' | 'turn into', label: string) {
    // The insert trigger is an icon and Turn into shows the block's name: they are the toolbar's
    // two menu buttons, in that order.
    // Each is a toggle item that reports whether its menu is open.
    const triggers = [...document.querySelectorAll<HTMLElement>('[aria-haspopup="menu"]')]
    const trigger = triggers[which === 'insert' ? 0 : 1]
    if (!trigger) throw new Error(`no ${which} menu`)
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: 'mouse' })
    // Turn into's entries are radio items: one of them is the block's type.
    const role = which === 'insert' ? 'menuitem' : 'menuitemradio'
    const item = await screen.findByRole(role, { name: label })
    const menu = screen.getByRole('menu')
    // The open menu took focus from the editor. A browser's blur tells Slate at once; in jsdom the
    // blur comes while the editor is still the active element, and Slate only learns of it from its
    // next selection check.
    await waitFor(() => expect(editor.api.isFocused()).toBe(false))
    act(() => {
      fireEvent.click(item)
    })
    // The menu is shrinking away, and the editor has taken any focus the entry gave it.
    await settle()
    expect(menu.isConnected).toBe(true)
    // The entry slides out from under the pointer: Radix focuses the menu content.
    act(() => menu.focus())
    const animationEnd = Object.assign(new Event('animationend'), { animationName: 'exit' })
    act(() => {
      menu.dispatchEvent(animationEnd)
    })
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
    await settle()
  }

  test.each(['Bulleted list', 'Numbered list', 'To-do list', 'Heading 1'])(
    'the insert menu’s %s leaves the editor focused, and the next letter lands in it',
    async (label) => {
      const editor = mountWithToolbar([paragraph()])
      await choose(editor, 'insert', label)

      expect(document.activeElement).toBe(screen.getByTestId('article-body'))
      act(() => editor.tf.insertText('Z'))
      expect(editor.api.string(editor.api.block()?.[1] ?? [])).toBe('Z')
    },
  )

  test('Turn into’s Bulleted list leaves the editor focused', async () => {
    const editor = mountWithToolbar([paragraph('line')])
    await choose(editor, 'turn into', 'Bulleted list')

    expect(editor.children[0]).toMatchObject({ type: 'ul' })
    expect(document.activeElement).toBe(screen.getByTestId('article-body'))
  })

  /**
   * Stands in for a key typed into whatever has focus: jsdom moves no text on a key, so the test
   * writes the character into the focused field. It fails if focus is not in a text field.
   */
  function typeIntoFocus(char: string) {
    const field = document.activeElement
    if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) {
      throw new Error(`focus is on ${String(field?.tagName)}, not a text field`)
    }
    fireEvent.keyDown(field, { key: char })
    fireEvent.change(field, { target: { value: field.value + char } })
  }

  // react-textarea-autosize keeps a hidden textarea of its own, out of the tab order, to measure.
  const equationInput = 'textarea:not([tabindex="-1"])'

  test.each([
    ['Equation', equationInput],
    ['Inline Equation', equationInput],
    ['Link', 'input[placeholder="Paste link"]'],
  ])(
    'the insert menu’s %s leaves focus in its own input, and the next letter lands there',
    async (label, selector) => {
      const editor = mountWithToolbar([paragraph('plain')])
      await choose(editor, 'insert', label)

      const input = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector)
      expect(input).not.toBeNull()
      expect(document.activeElement).toBe(input)
      typeIntoFocus('x')
      expect(input?.value).toBe('x')
      expect(editor.api.string([])).toBe('plain')
    },
  )
})
