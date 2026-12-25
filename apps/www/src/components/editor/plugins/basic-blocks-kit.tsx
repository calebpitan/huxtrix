'use client'

import { BlockquoteRules, HeadingRules } from '@platejs/basic-nodes'
import {
  BlockquotePlugin,
  H1Plugin,
  H2Plugin,
  H3Plugin,
  HorizontalRulePlugin,
} from '@platejs/basic-nodes/react'

import { KEYS, RangeApi, createBlockStartInputRule } from 'platejs'
import { ParagraphPlugin } from 'platejs/react'

import { BlockquoteElement } from '@/components/ui/blockquote-node'
import { H2Element, H3Element, H4Element } from '@/components/ui/heading-node'
import { HrElement } from '@/components/ui/hr-node'
import { ParagraphElement } from '@/components/ui/paragraph-node'

/**
 * `---` or `___` at the start of an empty line turns it into a divider, on the third character.
 *
 * Plate's own rule leaves the first two characters inside the divider, where they are not drawn
 * but are saved, and its `___` waits for a space. This one fires only on an empty top-level line,
 * a paragraph that is a direct child of the editor: never in a code line (front matter and diffs
 * start with `---`), a list item, a quote, or a heading.
 *
 * The third character goes in as ordinary typing, and the conversion is its own undo step after
 * it. One undo gives back all three characters, which is how an author keeps a literal `---`
 * line: the rule matches only two characters before the one typed, so typing on adds to it.
 */
const dividerRule = (variant: '-' | '_') =>
  createBlockStartInputRule({
    trigger: variant,
    match: variant === '-' ? /^(--|—)$/ : '__',
    enabled: ({ editor }) => {
      const entry = editor.api.block()
      return entry !== undefined && entry[1].length === 1 && entry[0].type === KEYS.p
    },
    apply: ({ editor, insertText, options, text }, match) => {
      insertText(text, options)
      const typed = editor.selection
      if (!typed) return true
      editor.tf.withNewBatch(() => {
        editor.tf.delete({ at: { anchor: RangeApi.start(match.range), focus: typed.focus } })
        editor.tf.setNodes({ type: KEYS.hr })
        editor.tf.insertNodes({ type: KEYS.p, children: [{ text: '' }] }, { select: true })
      })
      return true
    },
  })

export const BasicBlocksKit = [
  ParagraphPlugin.withComponent(ParagraphElement),
  H1Plugin.configure({
    inputRules: [HeadingRules.markdown()],
    node: {
      component: H2Element,
    },
    rules: {
      break: { empty: 'reset' },
    },
    shortcuts: { toggle: { keys: 'mod+alt+1' } },
  }),
  H2Plugin.configure({
    inputRules: [HeadingRules.markdown()],
    node: {
      component: H3Element,
    },
    rules: {
      break: { empty: 'reset' },
    },
    shortcuts: { toggle: { keys: 'mod+alt+2' } },
  }),
  H3Plugin.configure({
    inputRules: [HeadingRules.markdown()],
    node: {
      component: H4Element,
    },
    rules: {
      break: { empty: 'reset' },
    },
    shortcuts: { toggle: { keys: 'mod+alt+3' } },
  }),
  BlockquotePlugin.configure({
    inputRules: [BlockquoteRules.markdown()],
    node: { component: BlockquoteElement },
    shortcuts: { toggle: { keys: 'mod+shift+period' } },
  }),
  HorizontalRulePlugin.configure({
    inputRules: [dividerRule('-'), dividerRule('_')],
    node: {
      component: HrElement,
    },
  }),
]
