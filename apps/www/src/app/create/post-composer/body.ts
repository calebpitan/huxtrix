import { type Descendant, KEYS, type TElement, type Value } from 'platejs'

import { imageNodeOf } from '@/components/editor/image-ref'
import { type DraftBody, draftBodyNodes } from '@/compositions/editor/draft-body'
import { platePlainText, serializePlateBody } from '@/compositions/editor/draft-text'
import type { ImageRef } from '@/lib/uploads/images'

const EMPTY_POST_VALUE: Value = [{ type: 'p', children: [{ text: '' }] }]

function isElement(node: Descendant): node is TElement {
  return typeof node === 'object' && node !== null && 'type' in node && 'children' in node
}

function isParagraph(node: unknown): node is TElement {
  return (
    typeof node === 'object' &&
    node !== null &&
    'type' in node &&
    node.type === 'p' &&
    'children' in node &&
    Array.isArray(node.children)
  )
}

function isInline(node: Descendant): boolean {
  if ('text' in node) return true
  return isElement(node) && node.type === KEYS.link
}

function inlinesFrom(node: Descendant): Descendant[] {
  if (isInline(node)) return [node]
  if (!isElement(node)) return []
  return node.children.flatMap((child) => inlinesFrom(child))
}

/** The body's nodes, or `null` when it holds none: empty, or a string that is not a JSON array */
function bodyNodes(body: DraftBody): Value | null {
  const nodes = draftBodyNodes(body)
  return nodes && nodes.length > 0 ? (nodes as Value) : null
}

/**
 * Which node of the body the composer shows: the first paragraph with text, else the first
 * paragraph; `-1` when the body has no paragraph. Read once, when the composer opens, so an edit
 * that empties that paragraph never moves the composer onto another.
 */
export function shownParagraphIndex(body: DraftBody): number {
  const nodes = bodyNodes(body)
  if (!nodes) return -1
  let first = -1
  for (const [index, node] of nodes.entries()) {
    if (!isParagraph(node)) continue
    if (first === -1) first = index
    if (platePlainText(node).trim()) return index
  }
  return first
}

export function postParagraphValue(body: DraftBody): Value {
  const node = bodyNodes(body)?.[shownParagraphIndex(body)]
  if (!isParagraph(node)) return EMPTY_POST_VALUE
  return [{ type: 'p', children: node.children }] as Value
}

/**
 * The article's body from a post: every node of the body, in order and unchanged, then one image
 * node per gallery reference. Nothing is dropped: the composer shows one paragraph, but the body
 * may hold what an article put there.
 */
export function articleBodyFromPost(body: DraftBody, media: readonly ImageRef[]): string {
  const nodes = bodyNodes(body) ?? EMPTY_POST_VALUE
  return serializePlateBody([...nodes, ...media.map(imageNodeOf)])
}

/**
 * The post's body as the draft holds it after the composer's edit: the paragraph it shows
 * (`index`, from {@link shownParagraphIndex}) replaced by `value`'s, and every other node kept. A
 * body with no paragraph gets it first. The children are the editor's own and the other nodes the
 * body's (by reference): nothing is copied or serialised on a change of the text.
 */
export function postBodyNodes(value: Value, body: DraftBody, index: number): Value {
  const paragraph = value.find((node) => node.type === 'p')
  const edited = { type: 'p', children: paragraph?.children ?? [{ text: '' }] } as Value[number]
  const nodes = bodyNodes(body)
  if (!nodes || !isParagraph(nodes[index])) return nodes ? [edited, ...nodes] : [edited]
  return nodes.map((node, at) => (at === index ? edited : node))
}

/**
 * {@link postBodyNodes} as JSON, `''` when nothing is left: no text and no image. For tests and
 * one-off readers only.
 */
export function serializePostBody(value: Value, body: DraftBody, index: number): string {
  return serializePlateBody(postBodyNodes(value, body, index))
}

export function flattenPostFragment(fragment: Descendant[]): Descendant[] {
  if (fragment.every(isInline)) return fragment

  const inlines: Descendant[] = []
  for (const node of fragment) {
    const part = inlinesFrom(node)
    if (part.length === 0) continue
    if (inlines.length > 0) inlines.push({ text: '\n' })
    inlines.push(...part)
  }

  return inlines.length > 0 ? inlines : [{ text: '' }]
}
