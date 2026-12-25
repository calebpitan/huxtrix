import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { BODY_MARKS, type PublishKind, checkPublishableBody, isBodyNodeType } from '@hux/content'
import { indentListItems, toggleList, unindentListItems } from '@platejs/list-classic'

import { KEYS, type Value } from 'platejs'
import { type PlateEditor, createPlateEditor } from 'platejs/react'
import { describe, expect, test } from 'vitest'

import { PostComposerKit } from '@/app/create/post-composer/plate'
import { setBlockType } from '@/components/editor/transforms-classic'
import { insertMenuGroups } from '@/components/ui/insert-toolbar-classic-button'
import { slashMenuGroups } from '@/components/ui/slash-node'
import { turnIntoMenuItems } from '@/components/ui/turn-into-toolbar-classic-button'
import { ArticleEditorKit } from '@/compositions/editor/ArticleEditor'

// What an author can make in the editors, walked against what publish accepts (`@hux/content`'s
// body table). Every insert, turn-into and list action of the menus, every mark, every Markdown
// shortcut, and a pasted document. Each result is a body publish accepts, or is on the refused list
// below with the problem publish names. A plugin, a menu item or a shortcut added later lands in
// neither and fails here: add it to the body table, or to the refused list with its reason.

/** A path under `apps/www`. */
const root = (relative: string) =>
  join(dirname(fileURLToPath(import.meta.url)), '../../..', relative)

/** Problems a body has, as `reason` or `reason:block`, each once, in order. Empty is not one. */
function problemsOf(value: unknown, kind: PublishKind = 'article'): string[] {
  const { problems } = checkPublishableBody(value, 1, { kind, hasMedia: false })
  const codes = problems
    .filter((problem) => problem.reason !== 'body-empty')
    .map((problem) => (problem.block ? `${problem.reason}:${problem.block}` : problem.reason))
  return [...new Set(codes)]
}

function articleEditor(value: Value = [{ type: 'p', children: [{ text: 'start' }] }]): PlateEditor {
  // Plate writes an id on every element outside tests; the stored bodies carry them.
  const editor = createPlateEditor({ plugins: ArticleEditorKit, value, nodeId: true })
  editor.tf.select(editor.api.end([0]))
  return editor
}

/** What an action leaves in the body: its problems, `[]` when accepted, or `throws`. */
function outcome(editor: PlateEditor, action: (editor: PlateEditor) => void): string[] | 'throws' {
  try {
    action(editor)
  } catch {
    return 'throws'
  }
  return problemsOf(editor.children)
}

const accepted: string[] = []

/**
 * What publish says about each thing an author can do that it does not accept. Each entry is
 * checked to be still reachable: when an editor change makes one publishable, its test fails until
 * the entry is removed.
 */
const REFUSED: Record<string, string[] | 'throws'> = {}

const reached = new Set<string>()

function expected(name: string): string[] | 'throws' {
  if (!Object.hasOwn(REFUSED, name)) return accepted
  reached.add(name)
  return REFUSED[name] ?? accepted
}

describe('the article editor, walked against the body table', () => {
  test('every node it registers is in the table, a mark, or named here', () => {
    const editor = articleEditor()
    const plugins = Object.values(
      editor.plugins as Record<string, { key: string; node: Record<string, unknown> }>,
    )
    const elements = plugins
      .filter((plugin) => plugin.node.isElement)
      .map((plugin) => plugin.node.type as string)
    const leaves = plugins
      .filter((plugin) => plugin.node.isLeaf)
      .map((plugin) => plugin.node.type as string)

    // A node the editor makes only while typing a command, never left in a saved body.
    const TRANSIENT = ['slash_input']
    // A decoration the code block draws; never stored.
    const DECORATIONS = ['code_syntax']
    // The suggestion mark: publish refuses it (body-has-suggestions).
    const REFUSED_MARKS = ['suggestion']

    expect(elements.filter((type) => !isBodyNodeType(type) && !TRANSIENT.includes(type))).toEqual(
      [],
    )
    expect(
      leaves.filter(
        (type) =>
          !(BODY_MARKS as readonly string[]).includes(type) &&
          !DECORATIONS.includes(type) &&
          !REFUSED_MARKS.includes(type),
      ),
    ).toEqual([])
  })

  // Each menu's own entries, run as the menu runs them (see `editor-menus.test.tsx`).
  const slashItems = slashMenuGroups.flatMap(({ items }) => items)
  test.each(slashItems.map((item) => [item.value, item] as const))(
    'the / menu: %s',
    (value, item) => {
      const result = outcome(articleEditor(), (editor) => item.onSelect(editor, item.value))
      expect(result).toEqual(expected(`slash:${value}`))
    },
  )

  const insertItems = insertMenuGroups.flatMap(({ items }) => items)
  test.each(insertItems.map((item) => [item.value, item] as const))(
    'the toolbar’s insert menu: %s',
    (value, item) => {
      const result = outcome(articleEditor(), (editor) => item.onSelect(editor, item.value))
      expect(result).toEqual(expected(`insert:${value}`))
    },
  )

  test.each(turnIntoMenuItems.map((item) => [item.value, item] as const))(
    'turn into: %s',
    (value, item) => {
      const result = outcome(articleEditor(), (editor) => {
        editor.tf.select([0])
        setBlockType(editor, item.value)
      })
      expect(result).toEqual(expected(`turn-into:${value}`))
    },
  )

  test.each([...BODY_MARKS])('the %s mark on selected text', (mark) => {
    const result = outcome(articleEditor(), (editor) => {
      editor.tf.select([0])
      editor.tf.toggleMark(mark)
    })
    expect(result).toEqual(accepted)
  })

  test.each([KEYS.ulClassic, KEYS.olClassic, KEYS.taskList])(
    'indent and outdent in a %s',
    (type) => {
      const editor = articleEditor([
        { type: 'p', children: [{ text: 'one' }] },
        { type: 'p', children: [{ text: 'two' }] },
      ])
      editor.tf.select({ anchor: editor.api.start([0])!, focus: editor.api.end([1])! })
      toggleList(editor, { type })
      expect(problemsOf(editor.children)).toEqual(accepted)

      editor.tf.select(editor.api.end([0, 1]))
      indentListItems(editor)
      expect(problemsOf(editor.children)).toEqual(accepted)
      unindentListItems(editor)
      expect(problemsOf(editor.children)).toEqual(accepted)
    },
  )

  // Typed character by character at the start of an empty paragraph, as an author types.
  const SHORTCUTS = [
    '# heading',
    '## heading',
    '### heading',
    '> quoted',
    '---',
    '—-',
    '___',
    '- item',
    '* item',
    '1. item',
    '1) item',
    '[] task',
    '[x] task',
    '```',
    '**bold** ',
    '__bold__ ',
    '*italic* ',
    '_italic_ ',
    '***both*** ',
    '~~struck~~ ',
    '`code` ',
    '==marked== ',
    '≡marked≡ ',
    '~sub~ ',
    '^sup^ ',
    '[a link](https://example.test) ',
    'https://example.test ',
    '-> (c) 1/2 "quoted" ^2 ~2 != ',
  ]
  test.each(SHORTCUTS)('typing %j', (typed) => {
    const result = outcome(articleEditor([{ type: 'p', children: [{ text: '' }] }]), (editor) => {
      for (const character of typed) editor.tf.insertText(character)
    })
    expect(result).toEqual(expected(`typing:${typed}`))
  })

  // Every text substitution the autoformat kit registers, read from its source, typed after a word.
  const substitutions = [
    ...readFileSync(root('src/components/editor/plugins/autoformat-kit.tsx'), 'utf8').matchAll(
      /match:\s*(\[[^\]]*\]|'[^']*'|"[^"]*")/g,
    ),
  ].flatMap(([, match]) =>
    [...(match ?? '').matchAll(/'([^']*)'|"([^"]*)"/g)].map(([, a, b]) => a ?? b ?? ''),
  )
  test('the autoformat kit has substitutions to walk', () => {
    expect(substitutions.length).toBeGreaterThan(50)
  })
  test.each(substitutions)('typing the substitution %j', (match) => {
    const result = outcome(articleEditor([{ type: 'p', children: [{ text: '' }] }]), (editor) => {
      for (const character of `word ${match} `) editor.tf.insertText(character)
    })
    expect(result).toEqual(accepted)
  })

  test('a pasted document', () => {
    const html = [
      '<h1>Title</h1>',
      '<h2>Section</h2>',
      '<p>Plain, <b>bold</b>, <i>italic</i>, <a href="https://example.test">a link</a>, ',
      '<span style="color: red">red</span>.</p>',
      '<ul><li>bullet</li><li>bullet</li></ul>',
      '<ol><li>number</li><li>number</li></ol>',
      '<table><tr><td>cell</td><td>cell</td></tr></table>',
      '<p><img src="https://example.test/a.png" alt="a"></p>',
    ].join('')
    const data = {
      getData: (type: string) => (type === 'text/html' ? html : type === 'text/plain' ? 'x' : ''),
      types: ['text/html', 'text/plain'],
      files: [] as File[],
      items: [],
    } as unknown as DataTransfer

    const result = outcome(articleEditor([{ type: 'p', children: [{ text: '' }] }]), (editor) => {
      editor.tf.insertData(data)
    })
    // The paste drops the image that came by address (#76: a note says images from links can't be
    // added), so nothing of it reaches publish. The link arrives with a target, which publish keeps.
    expect(result).toEqual([])
  })

  test('every refused entry is still something an author can do', () => {
    expect(Object.keys(REFUSED).filter((name) => !reached.has(name))).toEqual([])
  })
})

describe('the short post composer, walked against the composer’s shape', () => {
  function composer(): PlateEditor {
    const editor = createPlateEditor({
      plugins: PostComposerKit,
      value: [{ type: 'p', children: [{ text: '' }] }],
      nodeId: true,
    })
    editor.tf.select(editor.api.end([0]))
    return editor
  }

  test('typing, a newline, the code mark and a link', () => {
    const editor = composer()
    for (const character of 'one') editor.tf.insertText(character)
    editor.tf.insertBreak()
    for (const character of '`two` ') editor.tf.insertText(character)
    editor.tf.select([0])
    editor.tf.toggleMark(KEYS.code)
    editor.tf.select(editor.api.end([0]))
    for (const character of ' https://example.test ') editor.tf.insertText(character)
    expect(problemsOf(editor.children, 'post')).toEqual(accepted)
  })

  test('a pasted document is flattened into the one paragraph', () => {
    const html =
      '<h1>Title</h1><p><b>bold</b> <a href="https://example.test">link</a></p><ul><li>item</li></ul>'
    const data = {
      getData: (type: string) => (type === 'text/html' ? html : type === 'text/plain' ? 'x' : ''),
      types: ['text/html', 'text/plain'],
      files: [] as File[],
      items: [],
    } as unknown as DataTransfer
    const editor = composer()
    editor.tf.insertData(data)
    expect(problemsOf(editor.children, 'post')).toEqual(accepted)
  })
})
