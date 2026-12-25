// The article editor's three menus, run entry by entry in the editor `ArticleEditorKit` builds.
// The entries come from the menus' own lists and the registered types from the editor's own
// plugins, so an entry added later, or a plugin taken out, is walked with no change here.
import { LinkPlugin } from '@platejs/link/react'
import { insertInlineEquation } from '@platejs/math'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'

import { type Descendant, ElementApi, type Value } from 'platejs'
import { Plate, PlateContent, type PlateEditor, createPlateEditor } from 'platejs/react'
import { type MockInstance, afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { setBlockType } from '@/components/editor/transforms-classic'
import {
  InsertToolbarButton,
  insertMenuGroups,
} from '@/components/ui/insert-toolbar-classic-button'
import { slashMenuGroups } from '@/components/ui/slash-node'
import { Toolbar } from '@/components/ui/toolbar'
import { TooltipProvider } from '@/components/ui/tooltip'
import {
  TurnIntoToolbarButton,
  turnIntoMenuItems,
} from '@/components/ui/turn-into-toolbar-classic-button'
import { ArticleEditorKit } from '@/compositions/editor/ArticleEditor'

// @platejs/math imports KaTeX's stylesheet, which Node cannot load. Until the dom project
// transforms that package, the two equation entries are run for a throw or a dialog only.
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

// jsdom has no layout. The link box places itself at the selection's rectangle.
if (!('getBoundingClientRect' in Range.prototype)) {
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', { value: () => new DOMRect() })
}
if (!('getClientRects' in Range.prototype)) {
  Object.defineProperty(Range.prototype, 'getClientRects', { value: () => [] })
}

const text = (value = '') => [{ text: value }]
const paragraph = (value = '') => ({ type: 'p', children: text(value) })

/** The editor as the article screen mounts it, drawn, with the cursor at the end of the first line. */
function mountEditor(value: Value = [paragraph('start')]): PlateEditor {
  const editor = createPlateEditor({ plugins: ArticleEditorKit, value })
  render(
    <Plate editor={editor}>
      <PlateContent data-testid="article-body" />
    </Plate>,
  )
  act(() => {
    editor.tf.select(editor.api.end([0]))
  })
  return editor
}

/** The element types the editor registers a plugin for. */
function registeredTypes(editor: PlateEditor): Set<string> {
  return new Set(
    Object.values(editor.plugins as Record<string, { node: { isElement?: boolean; type: string } }>)
      .filter((plugin) => plugin.node.isElement)
      .map((plugin) => plugin.node.type),
  )
}

/** Every element type in a value, nested ones included. */
function elementTypes(nodes: Descendant[]): string[] {
  return nodes.flatMap((node) =>
    ElementApi.isElement(node) ? [node.type, ...elementTypes(node.children)] : [],
  )
}

interface MenuEntry {
  name: string
  run: (editor: PlateEditor) => void
}

const slashEntries: MenuEntry[] = slashMenuGroups.flatMap(({ group, items }) =>
  items.map((item) => ({
    name: `${group} › ${item.label ?? item.value}`,
    run: (editor) => item.onSelect(editor, item.value),
  })),
)

const insertEntries: MenuEntry[] = insertMenuGroups.flatMap(({ group, items }) =>
  items.map((item) => ({
    name: `${group} › ${item.label ?? item.value}`,
    // As the menu does: the entry, then the editor takes focus back.
    run: (editor) => {
      item.onSelect(editor, item.value)
      editor.tf.focus()
    },
  })),
)

const turnIntoEntries: MenuEntry[] = turnIntoMenuItems.map((item) => ({
  name: item.label,
  // As the menu's onValueChange does, on the block the cursor is in.
  run: (editor) => setBlockType(editor, item.value),
}))

describe('the menus offer only what the article editor has', () => {
  test('each menu offers these entries, in this order', () => {
    expect(
      slashMenuGroups.map(({ group, items }) => [group, items.map((item) => item.label)]),
    ).toEqual([
      [
        'Basic blocks',
        [
          'Text',
          'Heading 1',
          'Heading 2',
          'Heading 3',
          'Bulleted list',
          'Numbered list',
          'To-do list',
          'Code Block',
          'Image',
          'Blockquote',
        ],
      ],
      ['Advanced blocks', ['Equation']],
      ['Inline', ['Inline Equation']],
    ])
    expect(
      insertMenuGroups.map(({ group, items }) => [group, items.map((item) => item.label)]),
    ).toEqual([
      [
        'Basic blocks',
        ['Paragraph', 'Heading 1', 'Heading 2', 'Heading 3', 'Code', 'Quote', 'Divider'],
      ],
      ['Lists', ['Bulleted list', 'Numbered list', 'To-do list']],
      ['Media', ['Image']],
      ['Advanced blocks', ['Equation']],
      ['Inline', ['Link', 'Inline Equation']],
    ])
    expect(turnIntoMenuItems.map((item) => item.label)).toEqual([
      'Text',
      'Heading 1',
      'Heading 2',
      'Heading 3',
      'Bulleted list',
      'Numbered list',
      'To-do list',
      'Code',
      'Quote',
    ])
  })

  test('every group has an entry', () => {
    const groups = [...slashMenuGroups, ...insertMenuGroups]
    expect(groups.filter(({ items }) => items.length === 0).map(({ group }) => group)).toEqual([])
  })
})

describe('choosing an entry', () => {
  // The browser's own dialogs, each answered as a person dismissing it would.
  let dialogs: MockInstance[] = []
  beforeEach(() => {
    dialogs = [
      vi.spyOn(window, 'prompt').mockReturnValue(null),
      vi.spyOn(window, 'alert').mockReturnValue(undefined),
      vi.spyOn(window, 'confirm').mockReturnValue(false),
    ]
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  const menus: [string, MenuEntry[]][] = [
    ['the slash menu', slashEntries],
    ['the insert menu', insertEntries],
    ['Turn into', turnIntoEntries],
  ]
  for (const [menu, entries] of menus) {
    test.each(entries.map((entry) => [entry.name, entry] as const))(
      `${menu}: %s throws nothing, opens no dialog, and leaves only registered types`,
      (_name, entry) => {
        const editor = mountEditor()
        expect(() => act(() => entry.run(editor))).not.toThrow()
        for (const dialog of dialogs) expect(dialog).not.toHaveBeenCalled()

        const registered = registeredTypes(editor)
        expect(elementTypes(editor.children).filter((type) => !registered.has(type))).toEqual([])
      },
    )
  }
})

describe('the slash menu’s lists', () => {
  const lists = ['Bulleted list', 'Numbered list', 'To-do list']

  test.each(lists)(
    '%s makes the insert menu’s list, with the cursor in its item',
    async (label) => {
      const insertEntry = insertMenuGroups
        .flatMap(({ items }) => items)
        .find((item) => item.label === label)
      if (!insertEntry) throw new Error(`the insert menu has no ${label}`)
      const fromInsertMenu = createPlateEditor({ plugins: ArticleEditorKit, value: [paragraph()] })
      fromInsertMenu.tf.select(fromInsertMenu.api.end([0]))
      insertEntry.onSelect(fromInsertMenu, insertEntry.value)

      const editor = mountEditor([paragraph()])
      act(() => {
        editor.tf.insertText('/')
      })
      const option = await screen.findByRole('option', { name: label })
      act(() => {
        fireEvent.click(option)
      })

      expect(editor.children[0]).toEqual(fromInsertMenu.children[0])
      expect(editor.selection).toEqual({
        anchor: { path: [0, 0, 0, 0], offset: 0 },
        focus: { path: [0, 0, 0, 0], offset: 0 },
      })
    },
  )
})

describe('the insert menu’s Divider', () => {
  function chooseDivider(editor: PlateEditor) {
    const divider = insertEntries.find((entry) => entry.name === 'Basic blocks › Divider')
    if (!divider) throw new Error('the insert menu has no Divider')
    act(() => divider.run(editor))
  }

  test.each([
    ['an empty line', [paragraph()], 0],
    ['a line with text', [paragraph('start')], 1],
    ['an empty line with text after it', [paragraph(), paragraph('after')], 0],
  ] as const)('on %s leaves the cursor on an empty line after it', (_name, value, at) => {
    const editor = mountEditor(structuredClone([...value]))
    chooseDivider(editor)

    expect(editor.children[at]).toEqual({ type: 'hr', children: text() })
    expect(editor.children[at + 1]).toEqual(paragraph())
    expect(editor.selection).toEqual({
      anchor: { path: [at + 1, 0], offset: 0 },
      focus: { path: [at + 1, 0], offset: 0 },
    })

    act(() => {
      editor.tf.insertText('x')
    })
    expect(editor.children[at]).toEqual({ type: 'hr', children: text() })
    expect(editor.children[at + 1]).toEqual(paragraph('x'))
  })

  test('one undo takes the divider and the line after it away together', () => {
    const editor = mountEditor([paragraph('start')])
    const before = structuredClone(editor.children)
    chooseDivider(editor)
    act(() => {
      editor.undo()
    })
    expect(editor.children).toEqual(before)
  })
})

describe('a draft saved before the menus changed', () => {
  // Blocks the menus no longer make, and the slash menu's old indent-style lists. No migration
  // rewrites them: they open, take edits and delete as they did.
  const OLD: Value = [
    { type: 'toggle', children: text('a toggle') },
    { type: 'callout', icon: '💡', children: text('a callout') },
    { type: 'toc', children: text() },
    {
      type: 'column_group',
      children: [
        { type: 'column', width: '50%', children: [paragraph('left')] },
        { type: 'column', width: '50%', children: [paragraph('right')] },
      ],
    },
    { type: 'date', date: '2026-12-25', children: text() },
    { type: 'p', indent: 1, listStyleType: 'disc', children: text('bullet') },
    { type: 'p', indent: 1, listStyleType: 'decimal', children: text('number') },
    { type: 'p', indent: 1, listStyleType: 'todo', checked: true, children: text('task') },
  ]

  test('opens with its blocks kept, takes an edit, and deletes them', () => {
    const editor = mountEditor(structuredClone(OLD))
    expect(editor.children.slice(0, OLD.length)).toEqual(OLD)
    expect(screen.getByTestId('article-body').textContent).toContain('a callout')

    act(() => {
      editor.tf.select(editor.api.end([0]))
      editor.tf.insertText('!')
    })
    expect(editor.api.string([0])).toBe('a toggle!')

    expect(() =>
      act(() => {
        OLD.forEach(() => editor.tf.removeNodes({ at: [0] }))
      }),
    ).not.toThrow()
    expect(elementTypes(editor.children).filter((type) => type !== 'p')).toEqual([])
  })
})

describe('an entry chosen with the cursor inside a list, a code block, a quote or a heading', () => {
  const li = (value: string, ...lists: Descendant[]) => ({
    type: 'li',
    children: [{ type: 'lic', children: text(value) }, ...lists],
  })
  const after = paragraph('after')

  interface Start {
    name: string
    value: Value
    /** The text the cursor is at the end of */
    at: number[]
    /** The list or code block the cursor is in, at its own level */
    container?: number[]
    kind?: 'list' | 'code'
  }

  const STARTS: Start[] = [
    {
      name: 'a list item with text',
      value: [{ type: 'ul', children: [li('item')] }, after],
      at: [0, 0, 0, 0],
      container: [0],
      kind: 'list',
    },
    {
      name: 'the first of two items',
      value: [{ type: 'ul', children: [li('first item'), li('second item')] }, after],
      at: [0, 0, 0, 0],
      container: [0],
      kind: 'list',
    },
    {
      name: 'a nested item',
      value: [
        { type: 'ol', children: [li('outer', { type: 'ul', children: [li('inner')] })] },
        after,
      ],
      at: [0, 0, 1, 0, 0, 0],
      container: [0],
      kind: 'list',
    },
    {
      name: 'a to-do item',
      value: [
        {
          type: 'taskList',
          children: [{ ...li('task'), checked: false }],
        },
        after,
      ],
      at: [0, 0, 0, 0],
      container: [0],
      kind: 'list',
    },
    {
      name: 'an empty list item',
      value: [{ type: 'ul', children: [li('')] }, after],
      at: [0, 0, 0, 0],
      container: [0],
      kind: 'list',
    },
    {
      name: 'a code line with text',
      value: [
        {
          type: 'code_block',
          children: [
            { type: 'code_line', children: text('one') },
            { type: 'code_line', children: text('two') },
          ],
        },
        after,
      ],
      at: [0, 1, 0],
      container: [0],
      kind: 'code',
    },
    {
      name: 'an empty code line',
      value: [{ type: 'code_block', children: [{ type: 'code_line', children: text() }] }, after],
      at: [0, 0, 0],
      container: [0],
      kind: 'code',
    },
    {
      name: 'a quoted paragraph',
      value: [{ type: 'blockquote', children: [paragraph('quoted')] }, after],
      at: [0, 0, 0],
    },
    {
      name: 'a heading',
      value: [{ type: 'h1', children: text('title') }, after],
      at: [0, 0],
    },
  ]

  type EntryKind = 'block' | 'list' | 'inline' | 'turn-into' | 'turn-into-code'
  interface KindedEntry extends MenuEntry {
    kind: EntryKind
  }

  const LIST_TYPES = new Set(['ul', 'ol', 'taskList'])
  const INLINE_TYPES = new Set(['a', 'inline_equation'])
  const kindOf = (value: string): EntryKind =>
    LIST_TYPES.has(value) ? 'list' : INLINE_TYPES.has(value) ? 'inline' : 'block'

  const turnIntoKind = (value: string): EntryKind =>
    value === 'code_block' ? 'turn-into-code' : 'turn-into'

  const ENTRIES: KindedEntry[] = [
    ...slashMenuGroups.flatMap(({ group, items }) =>
      items.map((item) => ({
        name: `the slash menu: ${group} › ${item.label ?? item.value}`,
        kind: kindOf(item.value),
        run: (editor: PlateEditor) => item.onSelect(editor, item.value),
      })),
    ),
    ...insertMenuGroups.flatMap(({ group, items }) =>
      items
        // Image opens the file picker and inserts only once a file is chosen.
        .filter((item) => item.value !== 'img')
        .map((item) => ({
          name: `the insert menu: ${group} › ${item.label ?? item.value}`,
          kind: kindOf(item.value),
          run: (editor: PlateEditor) => {
            item.onSelect(editor, item.value)
            editor.tf.focus()
          },
        })),
    ),
    ...turnIntoMenuItems.map((item) => ({
      name: `Turn into: ${item.label}`,
      kind: turnIntoKind(item.value),
      run: (editor: PlateEditor) => setBlockType(editor, item.value),
    })),
  ]

  function mountAt(start: Start): PlateEditor {
    const editor = mountEditor(structuredClone(start.value))
    act(() => {
      editor.tf.select(editor.api.end(start.at))
    })
    return editor
  }

  function texts(nodes: Descendant[]): string[] {
    return nodes.flatMap((node) =>
      ElementApi.isElement(node) ? texts(node.children) : [node.text],
    )
  }

  /** Each place a list item or a code block holds what it may not. */
  function misplaced(nodes: Descendant[], path: number[] = []): string[] {
    return nodes.flatMap((node, index) => {
      if (!ElementApi.isElement(node)) return []
      const here = [...path, index]
      const wrong: string[] = []
      if (node.type === 'li') {
        node.children.forEach((child, i) => {
          const type = ElementApi.isElement(child) ? child.type : 'text'
          const allowed = i === 0 ? type === 'lic' : LIST_TYPES.has(type)
          if (!allowed) wrong.push(`${here.join('.')} li holds ${type}`)
        })
      }
      if (node.type === 'code_block') {
        for (const line of node.children) {
          const plain =
            ElementApi.isElement(line) &&
            line.type === 'code_line' &&
            line.children.every((child) => !ElementApi.isElement(child))
          if (!plain) wrong.push(`${here.join('.')} code_block holds more than plain code lines`)
        }
      }
      return [...wrong, ...misplaced(node.children, here)]
    })
  }

  const isUnder = (path: number[], ancestor: number[]) =>
    ancestor.every((index, i) => path[i] === index)

  const pairs = STARTS.flatMap((start) =>
    ENTRIES.map((entry) => [`${start.name}, ${entry.name}`, start, entry] as const),
  )

  test.each(pairs)('%s keeps the text and makes a valid body', (_name, start, entry) => {
    const editor = mountAt(start)
    const startTexts = texts(editor.children).filter(Boolean)

    act(() => entry.run(editor))

    // (1) Nothing the author wrote is lost.
    const result = texts(editor.children).join('\n')
    for (const value of startTexts) expect(result).toContain(value)
    // (2) No list item or code block holds what it may not.
    expect(misplaced(editor.children)).toEqual([])
    // (3) The value is what the editor's own rules leave it as.
    const settled = structuredClone(editor.children)
    act(() => editor.tf.normalize({ force: true }))
    expect(editor.children).toEqual(settled)

    // (4) The next letter typed lands where the entry put the cursor.
    act(() => editor.tf.insertText('Z'))
    expect(texts(editor.children).join('')).toContain('Z')
    const cursorBlock = editor.api.block()
    if (!cursorBlock) throw new Error('no block holds the cursor')
    const [block, blockPath] = cursorBlock
    const container = start.container
    if (container && start.kind) {
      const inContainer = isUnder(blockPath, container)
      if (entry.kind === 'inline' && start.kind === 'code') {
        expect(block.type).toBe('code_line')
      } else if (entry.kind === 'block' || (entry.kind === 'list' && start.kind === 'code')) {
        expect(inContainer).toBe(false)
      } else if (entry.kind === 'turn-into' && start.kind === 'code') {
        expect(editor.api.some({ at: blockPath, match: { type: 'code_block' } })).toBe(false)
      }
    }
  })

  test.each(pairs)('%s is one undo step', (_name, start, entry) => {
    const editor = mountAt(start)
    const before = structuredClone(editor.children)
    act(() => entry.run(editor))
    act(() => editor.undo())
    expect(editor.children).toEqual(before)
  })
})

describe('an inline entry with the cursor in a code line', () => {
  const codeBlock = [
    { type: 'code_block', children: [{ type: 'code_line', children: text('code') }] },
    paragraph('after'),
  ]

  // The math package is mocked here (see the top of the file), so the spy shows whether the
  // entry reached it at all.
  test.each(['the slash menu', 'the insert menu'])(
    '%s’s Inline Equation does nothing there',
    (menu) => {
      const groups = menu === 'the slash menu' ? slashMenuGroups : insertMenuGroups
      const entry = groups
        .flatMap(({ items }) => items)
        .find((item) => item.label === 'Inline Equation')
      if (!entry) throw new Error(`${menu} has no Inline Equation`)
      vi.mocked(insertInlineEquation).mockClear()

      const editor = mountEditor(structuredClone(codeBlock))
      act(() => entry.onSelect(editor, entry.value))

      expect(insertInlineEquation).not.toHaveBeenCalled()
      expect(editor.children.slice(0, 2)).toEqual(codeBlock)
    },
  )

  test('the insert menu’s Link opens no link box there', () => {
    const entry = insertMenuGroups
      .flatMap(({ items }) => items)
      .find((item) => item.label === 'Link')
    if (!entry) throw new Error('the insert menu has no Link')
    const editor = mountEditor(structuredClone(codeBlock))
    act(() => entry.onSelect(editor, entry.value))

    expect(editor.getOption(LinkPlugin, 'mode')).toBeFalsy()
    expect(editor.children.slice(0, 2)).toEqual(codeBlock)
  })
})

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

  test('the insert menu’s Equation, which keeps its own focus, does not move focus to the editor', async () => {
    const editor = mountWithToolbar([paragraph()])
    await choose(editor, 'insert', 'Equation')

    expect(document.activeElement).not.toBe(screen.getByTestId('article-body'))
  })
})
