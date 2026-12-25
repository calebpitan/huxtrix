// The article editor's three menus, run entry by entry in the editor `ArticleEditorKit` builds.
// The entries come from the menus' own lists and the registered types from the editor's own
// plugins, so an entry added later, or a plugin taken out, is walked with no change here.
import { act, fireEvent, render, screen } from '@testing-library/react'

import { type Descendant, ElementApi, type Value } from 'platejs'
import { Plate, PlateContent, type PlateEditor, createPlateEditor } from 'platejs/react'
import { type MockInstance, afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { setBlockType } from '@/components/editor/transforms-classic'
import { insertMenuGroups } from '@/components/ui/insert-toolbar-classic-button'
import { slashMenuGroups } from '@/components/ui/slash-node'
import { turnIntoMenuItems } from '@/components/ui/turn-into-toolbar-classic-button'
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
