// The divider shortcut, typed a character at a time in the editor `ArticleEditorKit` builds, so
// the list rules and the text substitutions that also listen for `-` and `_` are present.
import { type Value } from 'platejs'
import { type PlateEditor, createPlateEditor } from 'platejs/react'
import { describe, expect, test, vi } from 'vitest'

import { insertMenuGroups } from '@/components/ui/insert-toolbar-classic-button'
import { ArticleEditorKit } from '@/compositions/editor/ArticleEditor'

// @platejs/math imports KaTeX's stylesheet, which Node cannot load; nothing here needs math.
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

/** An editor whose cursor is at the start of the text at `at`. */
function editorAt(value: Value, at: number[]): PlateEditor {
  const editor = createPlateEditor({ plugins: ArticleEditorKit, value })
  editor.tf.select({ path: at, offset: 0 })
  return editor
}

/** `value` with the text at `at` replaced: what typing `typed` there leaves when no rule fires. */
function withText(value: Value, at: number[], typed: string): Value {
  const copy = structuredClone(value)
  let node: { children?: unknown[]; text?: string } = { children: copy }
  for (const index of at) node = (node.children?.[index] ?? {}) as typeof node
  node.text = typed
  return copy
}

function type(editor: PlateEditor, typed: string) {
  for (const character of typed) editor.tf.insertText(character)
}

/**
 * Types as a person does, each character in its own tick. Operations applied in one tick are one
 * undo step, so typing all three at once would undo to an empty line and prove nothing.
 */
async function typeInTicks(editor: PlateEditor, typed: string) {
  for (const character of typed) {
    editor.tf.insertText(character)
    await Promise.resolve()
    expect(editor.operations).toEqual([])
  }
}

/** The node the insert menu's Divider makes. */
function insertMenuDivider() {
  const divider = insertMenuGroups
    .flatMap(({ items }) => items)
    .find((item) => item.label === 'Divider')
  if (!divider) throw new Error('the insert menu has no Divider')
  const editor = editorAt([paragraph()], [0, 0])
  divider.onSelect(editor, divider.value)
  return editor.children[0]
}

const SHORTCUTS = ['---', '___', '—-']

describe('the divider shortcut on an empty line', () => {
  test.each(SHORTCUTS)('typing %j makes the insert menu’s divider, empty', (typed) => {
    const editor = editorAt([paragraph()], [0, 0])
    type(editor, typed)

    expect(editor.children[0]).toEqual({ type: 'hr', children: text() })
    expect(editor.children[0]).toEqual(insertMenuDivider())
    expect(editor.children[1]).toEqual(paragraph())
    expect(editor.selection).toEqual({
      anchor: { path: [1, 0], offset: 0 },
      focus: { path: [1, 0], offset: 0 },
    })
  })

  test.each(SHORTCUTS)('after %j, what is typed next goes on the next line', (typed) => {
    const editor = editorAt([paragraph()], [0, 0])
    type(editor, `${typed}next`)
    expect(editor.children.slice(0, 2)).toEqual([
      { type: 'hr', children: text() },
      paragraph('next'),
    ])
  })

  const cursorAt = (path: number[], offset: number) => ({
    anchor: { path, offset },
    focus: { path, offset },
  })

  test.each(SHORTCUTS)(
    'one undo after %j takes the divider away and gives back all three characters',
    async (typed) => {
      const editor = editorAt([paragraph()], [0, 0])
      await typeInTicks(editor, typed)
      expect(editor.children[0]).toEqual({ type: 'hr', children: text() })

      editor.undo()

      expect(editor.children).toEqual([paragraph(typed)])
      expect(editor.selection).toEqual(cursorAt([0, 0], typed.length))
    },
  )

  test.each(SHORTCUTS)('after that undo, typing on adds to the %j line', async (typed) => {
    const editor = editorAt([paragraph()], [0, 0])
    await typeInTicks(editor, typed)
    editor.undo()
    await typeInTicks(editor, '-x')

    expect(editor.children).toEqual([paragraph(`${typed}-x`)])
  })

  test.each(SHORTCUTS)('a second undo after %j takes the characters away', async (typed) => {
    const editor = editorAt([paragraph()], [0, 0])
    await typeInTicks(editor, typed)
    editor.undo()
    editor.undo()

    expect(editor.children).toEqual([paragraph()])
  })

  test.each(SHORTCUTS)('redo after the undo makes the %j divider again', async (typed) => {
    const editor = editorAt([paragraph()], [0, 0])
    await typeInTicks(editor, typed)
    const converted = structuredClone(editor.children)
    editor.undo()
    editor.redo()

    expect(editor.children).toEqual(converted)
    expect(editor.children[0]).toEqual({ type: 'hr', children: text() })
    expect(editor.selection).toEqual(cursorAt([1, 0], 0))
  })
})

describe('where the divider shortcut does not fire', () => {
  // A divider stands only between top-level blocks. In each of these the characters stay as typed.
  const CONTEXTS: { name: string; value: Value; at: number[] }[] = [
    {
      name: 'a code block line (front matter and diffs start with ---)',
      value: [{ type: 'code_block', children: [{ type: 'code_line', children: text() }] }],
      at: [0, 0, 0],
    },
    {
      name: 'a list item',
      value: [
        {
          type: 'ul',
          children: [{ type: 'li', children: [{ type: 'lic', children: text() }] }],
        },
      ],
      at: [0, 0, 0, 0],
    },
    {
      name: 'a line inside a quote',
      value: [{ type: 'blockquote', children: [paragraph()] }],
      at: [0, 0, 0],
    },
    {
      name: 'a heading',
      value: [{ type: 'h1', children: text() }],
      at: [0, 0],
    },
  ]

  for (const context of CONTEXTS) {
    test.each(['---', '___'])(`typing %j at the start of ${context.name}`, (typed) => {
      const editor = editorAt(structuredClone(context.value), context.at)
      type(editor, typed)

      expect(editor.children.slice(0, context.value.length)).toEqual(
        withText(context.value, context.at, typed),
      )
    })
  }

  test('typing --- after text on a line', () => {
    const editor = editorAt([paragraph('a')], [0, 0])
    editor.tf.select(editor.api.end([0]))
    type(editor, '---')
    expect(editor.children[0]).toEqual(paragraph('a---'))
  })
})

describe('the other rules that listen for - and _', () => {
  test.each([
    ['__bold__ ', { bold: true }],
    ['_italic_ ', { italic: true }],
  ] as const)('typing %j still makes the mark', (typed, mark) => {
    const editor = editorAt([paragraph()], [0, 0])
    type(editor, typed)
    expect(editor.children[0]).toMatchObject({
      type: 'p',
      children: [{ text: typed.replaceAll('_', '').trim(), ...mark }, { text: ' ' }],
    })
  })

  test('typing "- item" still makes a bulleted list', () => {
    const editor = editorAt([paragraph()], [0, 0])
    type(editor, '- item')
    expect(editor.children[0]).toEqual({
      type: 'ul',
      children: [{ type: 'li', children: [{ type: 'lic', children: text('item') }] }],
    })
  })
})
