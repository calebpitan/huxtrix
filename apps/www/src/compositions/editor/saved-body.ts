/**
 * The body as a draft save sends it: a plain JSON copy of the editor's value, without the images
 * that only exist in this browser, measured before anything is sent. No React, no Plate import: it
 * reads the value as plain data.
 */
import { DRAFT_BODY_MAX_BYTES, DRAFT_BODY_MAX_DEPTH } from '@hux/content'

export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue }

/** A saved body: an array of nodes, as `drafts.body` stores it. Each node is an object. */
export type SavedBody = Array<Record<string, JsonValue>>

/** What `toSavedBody` makes of an editor value. */
export type SavedBodyResult =
  | {
      kind: 'body'
      /** A fresh, plain JSON copy: nothing in it is shared with the editor */
      value: SavedBody
      /** `JSON.stringify(value)`, the text the server measures */
      json: string
      /** The UTF-8 length of `json` */
      bytes: number
    }
  | { kind: 'too-deep'; depth: number }
  | { kind: 'too-large'; bytes: number }

export interface SavedBodyLimits {
  /** The most UTF-8 bytes of the body's JSON (`DRAFT_BODY_MAX_BYTES`) */
  maxBytes: number
  /** The most levels of arrays and objects, the body's own array counting as one */
  maxDepth: number
}

/** The limits a draft save measures the body against: the server's own. */
export const DRAFT_SAVE_BODY_LIMITS: Readonly<SavedBodyLimits> = Object.freeze({
  maxBytes: DRAFT_BODY_MAX_BYTES,
  maxDepth: DRAFT_BODY_MAX_DEPTH,
})

export const EMPTY_SAVED_BODY_JSON = '[]'

const IMAGE_TYPE = 'img'
const PARAGRAPH_TYPE = 'p'
const encoder = new TextEncoder()

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** The UTF-8 length of a string. */
export function utf8Length(text: string): number {
  return encoder.encode(text).byteLength
}

/**
 * How many levels of arrays and objects `value` has: a scalar is 0, `[]` is 1, `[{}]` is 2.
 * Iterative, so a body nested far past the limit cannot overflow the stack. Stops counting at
 * `stopAfter`.
 */
export function jsonDepth(value: unknown, stopAfter = Number.POSITIVE_INFINITY): number {
  let deepest = 0
  const stack: Array<{ node: unknown; depth: number }> = [{ node: value, depth: 0 }]

  while (stack.length > 0) {
    const entry = stack.pop()
    if (!entry) break
    const { node, depth } = entry
    if (typeof node !== 'object' || node === null) continue

    const level = depth + 1
    if (level > deepest) deepest = level
    if (deepest > stopAfter) return deepest

    const children = Array.isArray(node) ? node : Object.values(node)
    for (const child of children) {
      if (typeof child === 'object' && child !== null) stack.push({ node: child, depth: level })
    }
  }

  return deepest
}

function isBlobImage(node: unknown): boolean {
  return (
    isRecord(node) &&
    node.type === IMAGE_TYPE &&
    typeof node.url === 'string' &&
    node.url.startsWith('blob:')
  )
}

/**
 * A copy of `nodes` without the `blob:` images. An element whose children were all such images is
 * left out too, and so on upward. An element that had no children to begin with is kept: only an
 * element emptied by taking images out goes. Returns `null` when the list itself was emptied that
 * way.
 */
function withoutBlobImages(nodes: unknown[]): unknown[] | null {
  const kept: unknown[] = []

  for (const node of nodes) {
    if (isBlobImage(node)) continue

    if (isRecord(node) && Array.isArray(node.children) && node.children.length > 0) {
      const children = withoutBlobImages(node.children)
      if (children === null) continue
      kept.push({ ...node, children })
      continue
    }

    kept.push(node)
  }

  if (nodes.length > 0 && kept.length === 0) return null
  return kept
}

function isEmptyParagraph(node: unknown): boolean {
  if (!isRecord(node) || node.type !== PARAGRAPH_TYPE || !Array.isArray(node.children)) return false
  return node.children.every((leaf) => isRecord(leaf) && leaf.text === '' && !('type' in leaf))
}

/**
 * True when a body is empty by its structure: no nodes, or nothing but empty paragraphs (a
 * paragraph whose children are all text leaves with no text). A body that is one equation, a
 * rule, or an empty code block is not empty.
 */
export function isEmptyBody(nodes: readonly unknown[]): boolean {
  return nodes.every(isEmptyParagraph)
}

/**
 * Turns an editor value into the body a save sends.
 *
 * - The depth is checked first, so nothing below walks a body nested past the limit.
 * - `img` elements whose `url` is a `blob:` URL are left out (#76 uploads them). The editor's value
 *   is never changed: this builds a copy.
 * - A body that is empty by structure becomes `[]`.
 * - The copy goes through `JSON.stringify` and `JSON.parse`, so it holds only strings, finite
 *   numbers, booleans, null, arrays and plain objects. superjson then sends it with no `meta`.
 * - The size is the UTF-8 length of that JSON, which is what the server measures.
 */
export function toSavedBody(value: unknown, limits: SavedBodyLimits): SavedBodyResult {
  const nodes = Array.isArray(value) ? value : []

  const depth = jsonDepth(nodes, limits.maxDepth)
  if (depth > limits.maxDepth) return { kind: 'too-deep', depth }

  const stripped = withoutBlobImages(nodes) ?? []
  const json = isEmptyBody(stripped) ? EMPTY_SAVED_BODY_JSON : JSON.stringify(stripped)
  const bytes = utf8Length(json)
  if (bytes > limits.maxBytes) return { kind: 'too-large', bytes }

  return { kind: 'body', value: JSON.parse(json) as SavedBody, json, bytes }
}

/**
 * Deep equality of two JSON values, ignoring the order of object keys (jsonb gives a body back
 * with its keys reordered). Iterative.
 */
export function jsonEqual(a: unknown, b: unknown): boolean {
  const stack: Array<[unknown, unknown]> = [[a, b]]

  while (stack.length > 0) {
    const pair = stack.pop()
    if (!pair) break
    const [left, right] = pair

    if (left === right) continue
    if (typeof left !== 'object' || typeof right !== 'object' || left === null || right === null) {
      return false
    }

    if (Array.isArray(left) || Array.isArray(right)) {
      if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) {
        return false
      }
      for (let index = 0; index < left.length; index++) stack.push([left[index], right[index]])
      continue
    }

    const leftRecord = left as Record<string, unknown>
    const rightRecord = right as Record<string, unknown>
    const leftKeys = Object.keys(leftRecord)
    if (leftKeys.length !== Object.keys(rightRecord).length) return false
    for (const key of leftKeys) {
      if (!Object.hasOwn(rightRecord, key)) return false
      stack.push([leftRecord[key], rightRecord[key]])
    }
  }

  return true
}
