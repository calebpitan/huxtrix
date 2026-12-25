import { checkPublishableBody, readableBody } from '@hux/content'
import { indentListItems, toggleList } from '@platejs/list-classic'

import { type Descendant, ElementApi, KEYS, type Value } from 'platejs'
import { type PlateEditor, createPlateEditor } from 'platejs/react'
import { describe, expect, test } from 'vitest'

import { setBlockType } from '@/components/editor/transforms-classic'
import { insertMenuGroups } from '@/components/ui/insert-toolbar-classic-button'
import { slashMenuGroups } from '@/components/ui/slash-node'
import { turnIntoMenuItems } from '@/components/ui/turn-into-toolbar-classic-button'
import { ArticleEditorKit } from '@/compositions/editor/ArticleEditor'

// Every menu entry, chosen with the cursor in each place an author's cursor can be: a list item, a
// nested one, a to-do item, a quoted line, a code line, a heading. The menus put a block after the
// lowest block the cursor is in, so an entry can leave a block where the body table allows none.
// Each pair's body passes the publish check and reads whole, or is listed in PLACED with what
// publish answers and what the body holds. This file reports; it fixes neither the editor nor the
// table.

/** The body as element types: `ul>li>lic` for one item, siblings in brackets. */
function shape(nodes: Descendant[]): string {
  return nodes
    .filter((node) => ElementApi.isElement(node))
    .map((node) => {
      const inner = shape(node.children)
      if (!inner) return node.type
      return inner.includes(',') ? `${node.type}>[${inner}]` : `${node.type}>${inner}`
    })
    .join(',')
}

/** What a body comes to: accepted and read whole, or the problems and the body's shape. */
function verdict(nodes: Value): string {
  const { problems } = checkPublishableBody(nodes, 1, { kind: 'article', hasMedia: false })
  const codes = [
    ...new Set(
      problems
        .filter((problem) => problem.reason !== 'body-empty')
        .map((problem) => (problem.block ? `${problem.reason}:${problem.block}` : problem.reason)),
    ),
  ]
  const read = readableBody(nodes, 1, new Map())
  if (read.status !== 'ok') codes.push('reader:unreadable')
  else if (read.truncated) codes.push('reader:truncated')
  return codes.length === 0 ? 'accepted' : `${codes.join(' ')} | ${shape(nodes)}`
}

const paragraph = (text: string) => ({ type: 'p', children: [{ text }] })

/** The editor as the article screen builds it, ids and normalizers included. */
function editorWith(value: Value): PlateEditor {
  return createPlateEditor({ plugins: ArticleEditorKit, value, nodeId: true })
}

const atEnd = (editor: PlateEditor, path: number[]) => editor.tf.select(editor.api.end(path))

/** Where the cursor starts, each made as an author makes it. */
const PLACES: Record<string, () => PlateEditor> = {
  'a bulleted list item': () => {
    const editor = editorWith([paragraph('item')])
    editor.tf.select([0])
    toggleList(editor, { type: KEYS.ulClassic })
    atEnd(editor, [0])
    return editor
  },
  'a nested list item': () => {
    const editor = editorWith([paragraph('one'), paragraph('two')])
    editor.tf.select({ anchor: editor.api.start([0])!, focus: editor.api.end([1])! })
    toggleList(editor, { type: KEYS.ulClassic })
    atEnd(editor, [0, 1])
    indentListItems(editor)
    atEnd(editor, [0])
    return editor
  },
  'a to-do item': () => {
    const editor = editorWith([paragraph('task')])
    editor.tf.select([0])
    toggleList(editor, { type: KEYS.taskList })
    atEnd(editor, [0])
    return editor
  },
  'a paragraph inside a quote': () => {
    const editor = editorWith([paragraph('quoted')])
    editor.tf.select([0])
    setBlockType(editor, KEYS.blockquote)
    atEnd(editor, [0])
    return editor
  },
  'a code line': () => {
    const editor = editorWith([paragraph('code')])
    editor.tf.select([0])
    setBlockType(editor, KEYS.codeBlock)
    atEnd(editor, [0])
    return editor
  },
  'a heading': () => {
    const editor = editorWith([paragraph('heading')])
    editor.tf.select([0])
    setBlockType(editor, KEYS.h2)
    atEnd(editor, [0])
    return editor
  },
}

/** Each start's shape, so a change in how the editor makes one shows here first. */
const STARTS: Record<string, string> = {
  'a bulleted list item': 'ul>li>lic,p',
  'a nested list item': 'ul>[li>[lic,ul>li>lic]],p',
  'a to-do item': 'taskList>li>lic,p',
  'a paragraph inside a quote': 'blockquote>p,p',
  'a code line': 'code_block>code_line,p',
  'a heading': 'h2,p',
}

interface Entry {
  name: string
  run: (editor: PlateEditor) => void
}

const ENTRIES: Entry[] = [
  ...slashMenuGroups.flatMap(({ items }) =>
    items.map((item) => ({
      name: `slash:${item.label ?? item.value}`,
      run: (editor: PlateEditor) => item.onSelect(editor, item.value),
    })),
  ),
  ...insertMenuGroups.flatMap(({ items }) =>
    items.map((item) => ({
      name: `insert:${item.label ?? item.value}`,
      run: (editor: PlateEditor) => item.onSelect(editor, item.value),
    })),
  ),
  ...turnIntoMenuItems.map((item) => ({
    name: `turn-into:${item.label}`,
    // As the menu's onValueChange does, on the block the cursor is in.
    run: (editor: PlateEditor) => setBlockType(editor, item.value),
  })),
]

/**
 * Pairs whose body publish does not accept, or the reader does not read whole: what publish
 * answers, then the body's shape. Each is checked to be still what happens.
 */
const PLACED: Record<string, string> = {
  // The menus act on the code line the cursor is in: a list, a quote or an equation lands inside
  // the code block, or the line takes the type and keeps its place. The body table allows only
  // code lines of text in a code block.
  'slash:Bulleted list in a code line':
    'body-unsupported-block:other | code_block>[code_line,code_line>li>lic],p',
  'slash:Numbered list in a code line':
    'body-unsupported-block:other | code_block>[code_line,code_line>li>lic],p',
  'slash:To-do list in a code line':
    'body-unsupported-block:other | code_block>[code_line,code_line>li>lic],p',
  'slash:Blockquote in a code line':
    'body-unsupported-block:other | code_block>[code_line,code_line>p],p',
  'slash:Equation in a code line':
    'body-unsupported-block:other | code_block>[code_line,code_line],p',
  'slash:Inline Equation in a code line':
    'body-unsupported-block:other | code_block>code_line>inline_equation,p',
  'insert:Quote in a code line':
    'body-unsupported-block:other | code_block>[code_line,code_line>p],p',
  'insert:Bulleted list in a code line':
    'body-unsupported-block:other | code_block>[code_line,code_line>li>lic],p',
  'insert:Numbered list in a code line':
    'body-unsupported-block:other | code_block>[code_line,code_line>li>lic],p',
  'insert:To-do list in a code line':
    'body-unsupported-block:other | code_block>[code_line,code_line>li>lic],p',
  'insert:Equation in a code line':
    'body-unsupported-block:other | code_block>[code_line,code_line],p',
  'insert:Inline Equation in a code line':
    'body-unsupported-block:other | code_block>code_line>inline_equation,p',
  'turn-into:Bulleted list in a code line':
    'body-unsupported-block:other | code_block>code_line>li>lic,p',
  'turn-into:Numbered list in a code line':
    'body-unsupported-block:other | code_block>code_line>li>lic,p',
  'turn-into:To-do list in a code line':
    'body-unsupported-block:other | code_block>code_line>li>lic,p',
  'turn-into:Quote in a code line':
    'body-unsupported-block:other | code_block>code_line>code_line,p',
}

const results: Record<string, string> = {}

describe('every menu entry, from every place the cursor can be', () => {
  test.each(Object.entries(STARTS))('the start, %s, is %s and publishes', (place, start) => {
    const editor = PLACES[place]()
    expect(shape(editor.children)).toBe(start)
    expect(verdict(editor.children)).toBe('accepted')
  })

  const pairs = Object.keys(PLACES).flatMap((place) =>
    ENTRIES.map((entry) => [`${entry.name} in ${place}`, place, entry] as const),
  )
  test.each(pairs)('%s', (name, place, entry) => {
    const editor = PLACES[place]()
    let result: string
    try {
      entry.run(editor)
      editor.tf.normalize({ force: true })
      result = verdict(editor.children)
    } catch (error) {
      result = `throws ${(error as Error).message}`
    }
    results[name] = result
    expect(result).toBe(PLACED[name] ?? 'accepted')
  })

  test('every listed pair is still one an author can make', () => {
    expect(Object.keys(PLACED).filter((name) => !(name in results))).toEqual([])
  })
})
