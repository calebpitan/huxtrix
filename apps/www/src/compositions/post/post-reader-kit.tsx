import 'server-only'

import type { ReadableBlock } from '@hux/content'
import {
  BaseBlockquotePlugin,
  BaseH1Plugin,
  BaseH2Plugin,
  BaseH3Plugin,
} from '@platejs/basic-nodes'
import { BaseHorizontalRulePlugin } from '@platejs/basic-nodes'
import { BaseCodeBlockPlugin, BaseCodeLinePlugin, BaseCodeSyntaxPlugin } from '@platejs/code-block'
import {
  BaseBulletedListPlugin,
  BaseListItemContentPlugin,
  BaseListItemPlugin,
  BaseListPlugin,
  BaseNumberedListPlugin,
  BaseTaskListPlugin,
} from '@platejs/list-classic'

import { all, createLowlight } from 'lowlight'
import { BaseParagraphPlugin, createSlatePlugin } from 'platejs'
import type { SlateElementProps } from 'platejs/static'
import { SlateElement } from 'platejs/static'

import { BaseBasicMarksKit } from '@/components/editor/plugins/basic-marks-base-kit'
import { StaticEquationElement } from '@/components/editor/static/StaticEquationElement'
import { StaticInlineEquationElement } from '@/components/editor/static/StaticInlineEquationElement'
import { StaticLinkElement } from '@/components/editor/static/StaticLinkElement'
import { StaticListItemElement } from '@/components/editor/static/StaticListItemElement'
import { BlockquoteElementStatic } from '@/components/ui/blockquote-node-static'
import {
  CodeBlockElementStatic,
  CodeLineElementStatic,
  CodeSyntaxLeafStatic,
} from '@/components/ui/code-block-node-static'
import {
  H2ElementStatic,
  H3ElementStatic,
  H4ElementStatic,
} from '@/components/ui/heading-node-static'
import { HrElementStatic } from '@/components/ui/hr-node-static'
import { ParagraphElementStatic } from '@/components/ui/paragraph-node-static'

import { PostImageElement } from './PostImageElement'

// The editor's grammar set. The reducer keeps a block's language only when the picker offers it
// and the post's highlight budget allows, and never `auto`, so detection never runs.
const lowlight = createLowlight(all)

/**
 * The nodes with every code block's language kept only when this highlighter knows it. The picker
 * offers a few languages lowlight does not have (`mermaid`, `solidity`, ...); without this, each
 * one would make the highlighter warn on the console. Code blocks sit at the top or in quotes.
 */
export function withKnownLanguages(nodes: ReadableBlock[]): ReadableBlock[] {
  return nodes.map((node) => {
    if (node.type === 'blockquote') return { ...node, children: withKnownLanguages(node.children) }
    if (node.type !== 'code_block' || node.lang === undefined || lowlight.registered(node.lang)) {
      return node
    }
    const { lang, ...plain } = node
    void lang
    return plain
  })
}

function BulletedList(props: SlateElementProps) {
  return <SlateElement {...props} as="ul" className="my-2 list-disc ps-6" />
}

function NumberedList(props: SlateElementProps) {
  return <SlateElement {...props} as="ol" className="my-2 list-decimal ps-6" />
}

function TaskList(props: SlateElementProps) {
  return <SlateElement {...props} as="ul" className="my-2 list-none ps-1" />
}

function ListItemContent(props: SlateElementProps) {
  return <SlateElement {...props} />
}

const LinkPlugin = createSlatePlugin({
  key: 'a',
  node: { isElement: true, isInline: true, component: StaticLinkElement },
})

const EquationPlugin = createSlatePlugin({
  key: 'equation',
  node: { isElement: true, isVoid: true, component: StaticEquationElement },
})

const InlineEquationPlugin = createSlatePlugin({
  key: 'inline_equation',
  node: { isElement: true, isInline: true, isVoid: true, component: StaticInlineEquationElement },
})

const ImagePlugin = createSlatePlugin({
  key: 'img',
  node: { isElement: true, isVoid: true, component: PostImageElement },
})

/**
 * What a reader's page draws a post body with: exactly the node types `readableBody` gives, and
 * nothing that edits, suggests, comments or reads an author's string into a `style`. The page's
 * title is its only `<h1>`, so the body's headings move one level down, as the editor shows them.
 */
export const PostReaderKit = [
  BaseParagraphPlugin.withComponent(ParagraphElementStatic),
  BaseH1Plugin.withComponent(H2ElementStatic),
  BaseH2Plugin.withComponent(H3ElementStatic),
  BaseH3Plugin.withComponent(H4ElementStatic),
  BaseBlockquotePlugin.withComponent(BlockquoteElementStatic),
  BaseHorizontalRulePlugin.withComponent(HrElementStatic),
  ...BaseBasicMarksKit,
  BaseCodeBlockPlugin.configure({
    node: { component: CodeBlockElementStatic },
    options: { lowlight },
  }),
  BaseCodeLinePlugin.withComponent(CodeLineElementStatic),
  BaseCodeSyntaxPlugin.withComponent(CodeSyntaxLeafStatic),
  BaseListPlugin,
  BaseBulletedListPlugin.withComponent(BulletedList),
  BaseNumberedListPlugin.withComponent(NumberedList),
  BaseTaskListPlugin.withComponent(TaskList),
  BaseListItemPlugin.withComponent(StaticListItemElement),
  BaseListItemContentPlugin.withComponent(ListItemContent),
  LinkPlugin,
  EquationPlugin,
  InlineEquationPlugin,
  ImagePlugin,
]
