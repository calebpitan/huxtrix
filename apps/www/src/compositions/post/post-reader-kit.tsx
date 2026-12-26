import 'server-only'

import type { ReadableBlock } from '@hux/content'
import { BaseCodeBlockPlugin, BaseCodeSyntaxPlugin } from '@platejs/code-block'

import { all, createLowlight } from 'lowlight'
import { createSlatePlugin } from 'platejs'

import { StaticEquationElement } from '@/components/editor/static/StaticEquationElement'
import { StaticInlineEquationElement } from '@/components/editor/static/StaticInlineEquationElement'
import { StaticLinkElement } from '@/components/editor/static/StaticLinkElement'
import { BodyStaticPlugins } from '@/components/editor/static/body-static-plugins'
import {
  CodeBlockElementStatic,
  CodeSyntaxLeafStatic,
} from '@/components/ui/code-block-node-static'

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
 * nothing that edits, suggests, comments or reads an author's string into a `style`. The shared
 * plugins move the body's headings one level down (`BodyStaticPlugins`); this adds highlighted
 * code, links, equations and images.
 */
export const PostReaderKit = [
  ...BodyStaticPlugins,
  BaseCodeBlockPlugin.configure({
    node: { component: CodeBlockElementStatic },
    options: { lowlight },
  }),
  BaseCodeSyntaxPlugin.withComponent(CodeSyntaxLeafStatic),
  LinkPlugin,
  EquationPlugin,
  InlineEquationPlugin,
  ImagePlugin,
]
