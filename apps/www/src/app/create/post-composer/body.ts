import { type Descendant, KEYS, type TElement, type TImageElement, type Value } from 'platejs'

import { type DraftBody, draftBodyNodes } from '@/compositions/editor/draft-body'
import { platePlainText } from '@/compositions/editor/draft-text'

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

export function postParagraphValue(body: DraftBody): Value {
  const parsed = draftBodyNodes(body)
  if (!parsed) return EMPTY_POST_VALUE

  let first: Value | null = null
  for (const node of parsed) {
    if (!isParagraph(node)) continue
    const paragraph = [{ type: 'p', children: node.children }] as Value
    first ??= paragraph
    if (platePlainText(node).trim()) return paragraph
  }

  return first ?? EMPTY_POST_VALUE
}

export function articleBodyFromPost(body: DraftBody, media: string[]): string {
  const paragraph = postParagraphValue(body)[0]
  const images: TImageElement[] = media.map((url) => ({
    type: KEYS.img,
    url,
    children: [{ text: '' }],
  }))
  const value: Value = [paragraph, ...images]
  if (platePlainText(value).trim().length === 0 && images.length === 0) return ''
  return JSON.stringify(value)
}

/**
 * The post's body as the draft holds it: its one paragraph, as nodes. The children are the
 * editor's own (by reference): nothing is copied or serialised on a change of the text.
 */
export function postBodyNodes(value: Value): Value {
  const paragraph = value.find((node) => node.type === 'p')
  return [{ type: 'p', children: paragraph?.children ?? [{ text: '' }] }]
}

/** The post's body as JSON, `''` when it holds no text. For tests and one-off readers only. */
export function serializePostBody(value: Value): string {
  const stored = postBodyNodes(value)
  if (platePlainText(stored).trim().length === 0) return ''
  return JSON.stringify(stored)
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
