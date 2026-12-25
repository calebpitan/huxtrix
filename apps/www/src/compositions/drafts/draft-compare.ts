/**
 * What differs between this device's draft and the saved copy a conflict handed back (#72): the
 * saved fields as plain values, and the body as one marked document. Imported only by the conflict
 * dialog's chunk, which is loaded when a conflict happens. `@platejs/diff` itself is in the
 * editor's code already, through `@platejs/suggestion`.
 *
 * The body comparison is `computeDiff(saved, device)` from `@platejs/diff`: a leaf or a node marked
 * `delete` is only in the saved copy, one marked `insert` only on this device. Neither side is
 * "before". Its marks are then widened to whole words (`widenToWords`).
 */
import { INLINE_TYPES } from '@hux/content'
import { computeDiff } from '@platejs/diff'

import type { Descendant } from 'platejs'

import { isEmptyBody, jsonEqual } from '@/compositions/editor/saved-body'
import {
  SAVED_FIELDS,
  type SavedFieldName,
  type SavedFieldsWithoutBody,
  diffFieldsWithoutBody,
} from '@/compositions/editor/saved-fields'

/** A saved field other than the body. */
export type ComparedField = Exclude<SavedFieldName, 'body'>

/** The saved fields other than the body that differ, in `SAVED_FIELDS` order. */
export function differingFields(
  device: SavedFieldsWithoutBody,
  saved: SavedFieldsWithoutBody,
): ComparedField[] {
  const changed = diffFieldsWithoutBody(device, saved)
  return SAVED_FIELDS.filter(
    (name): name is ComparedField => name !== 'body' && Object.hasOwn(changed, name),
  )
}

/** Which side a mark says the text is on. */
export type DiffSide = 'device' | 'saved'

/** What `computeDiff` writes on a node it marks. */
export interface DiffMark {
  diff?: boolean
  diffOperation?:
    | { type: 'insert' }
    | { type: 'delete' }
    | {
        type: 'update'
        properties: Record<string, unknown>
        newProperties: Record<string, unknown>
      }
}

export type BodyComparison =
  /** The two bodies are the same */
  | { kind: 'same' }
  /** One document: the saved copy's and this device's nodes, each difference marked */
  | { kind: 'compared'; nodes: Descendant[] }
  /** The comparison could not be made: the dialog says so, and every choice still works */
  | { kind: 'unavailable' }

const isInline = (node: unknown) =>
  typeof node === 'object' &&
  node !== null &&
  'type' in node &&
  typeof node.type === 'string' &&
  INLINE_TYPES.has(node.type)

/**
 * Compares the saved copy's body with this device's. `undefined` for a body the page cannot read.
 * A comparison that throws, or a body that is not nodes, answers `unavailable`.
 */
export function compareBodies(saved: unknown, device: unknown): BodyComparison {
  if (!Array.isArray(saved) || !Array.isArray(device)) return { kind: 'unavailable' }
  if (jsonEqual(saved, device) || (isEmptyBody(saved) && isEmptyBody(device))) {
    return { kind: 'same' }
  }
  try {
    const nodes = computeDiff(saved as Descendant[], device as Descendant[], {
      isInline,
      // Plate's node ids differ between two tabs for the same block; they are not content.
      ignoreProps: ['id'],
    })
    return { kind: 'compared', nodes: widenToWords(nodes) }
  } catch {
    return { kind: 'unavailable' }
  }
}

/** The element that stands for a run of top-level blocks both sides hold as they are. */
export const UNCHANGED_RUN = 'diff_unchanged'

/** A run of unchanged blocks, as `collapseUnchanged` leaves it */
export interface UnchangedRun {
  type: typeof UNCHANGED_RUN
  count: number
  children: [{ text: '' }]
}

/** Whether a node, or anything inside it, is marked as on one side only. */
function hasChange(node: unknown): boolean {
  if (typeof node !== 'object' || node === null) return false
  if ('diffOperation' in node && node.diffOperation !== undefined) return true
  return 'children' in node && Array.isArray(node.children) && node.children.some(hasChange)
}

/**
 * Folds each run of top-level blocks that neither side changed into one `UNCHANGED_RUN` element
 * with its count, keeping one block of context on each side of a change. A run that would fold a
 * single block keeps it: a line saying "1 unchanged paragraph" is no shorter. A long article with
 * one changed paragraph shows that paragraph, its neighbours, and two such lines. For drawing only:
 * `compareBodies` answers every block, so each side's text can be read back (`sideText`).
 */
export function collapseUnchanged(nodes: Descendant[]): Descendant[] {
  const changed = nodes.map(hasChange)
  if (!changed.includes(true)) return nodes
  // A block is shown when it changed, or sits next to one that did.
  const shown = changed.map(
    (isChanged, index) => isChanged || changed[index - 1] === true || changed[index + 1] === true,
  )
  const out: Descendant[] = []
  let index = 0
  while (index < nodes.length) {
    if (shown[index]) {
      const node = nodes[index]
      if (node !== undefined) out.push(node)
      index++
      continue
    }
    let end = index
    while (end < nodes.length && !shown[end]) end++
    const count = end - index
    if (count === 1) {
      const node = nodes[index]
      if (node !== undefined) out.push(node)
    } else {
      const run: UnchangedRun = { type: UNCHANGED_RUN, count, children: [{ text: '' }] }
      out.push(run as unknown as Descendant)
    }
    index = end
  }
  return out
}

type Leaf = { text: string } & DiffMark & Record<string, unknown>

const isLeaf = (node: unknown): node is Leaf =>
  typeof node === 'object' && node !== null && 'text' in node && typeof node.text === 'string'

const opOf = (node: DiffMark) => node.diffOperation?.type

/** A leaf marked as on one side only. */
const isOneSided = (node: unknown): node is Leaf =>
  isLeaf(node) && (opOf(node) === 'insert' || opOf(node) === 'delete')

/** A letter, a digit, or a character inside a word. */
const WORD_CHAR = /[\p{L}\p{N}\p{M}_'’-]/u
const TRAILING_WORD = /[\p{L}\p{N}\p{M}_'’-]+$/u
const LEADING_WORD = /^[\p{L}\p{N}\p{M}_'’-]+/u

function withoutMark(leaf: Leaf): Leaf {
  const { diff: _, diffOperation: __, ...plain } = leaf
  return plain
}

function marked(leaf: Leaf, text: string, type: 'insert' | 'delete'): Leaf {
  return { ...withoutMark(leaf), text, diff: true, diffOperation: { type } }
}

/**
 * Widens each change inside a line to whole words: "T" kept, "wo" removed and "hree" added reads as
 * "Two" only in the saved copy and "Three" only on this device. Text shared by both sides that is
 * part of a changed word is moved into both marked runs, with its own marks, so neither side's
 * text gains, loses or moves a character: the saved copy's text is every leaf not marked `insert`,
 * this device's every leaf not marked `delete`, as before.
 */
export function widenToWords(nodes: Descendant[]): Descendant[] {
  return nodes.map((node) => widenNode(node))
}

const hasChildren = (node: Descendant): node is Descendant & { children: Descendant[] } =>
  'children' in node && Array.isArray(node.children)

function widenNode(node: Descendant): Descendant {
  if (isLeaf(node) || !hasChildren(node)) return node
  const children = node.children.map((child) => widenNode(child))
  return { ...node, children: widenRuns(children) }
}

/** Widens the changes in each run of sibling text leaves. */
function widenRuns(children: Descendant[]): Descendant[] {
  const out: Descendant[] = []
  let index = 0
  while (index < children.length) {
    const child = children[index]
    if (!isOneSided(child)) {
      out.push(child)
      index += 1
      continue
    }

    const saved: Leaf[] = []
    const device: Leaf[] = []
    const push = (leaf: Leaf) => {
      if (opOf(leaf) === 'insert') device.push(leaf)
      else if (opOf(leaf) === 'delete') saved.push(leaf)
    }

    // To the left: the end of a shared word the change starts inside.
    const previous = out.at(-1)
    // A shared leaf: on both sides, its marks unchanged.
    if (isLeaf(previous) && opOf(previous) === undefined && WORD_CHAR.test(child.text.charAt(0))) {
      const tail = TRAILING_WORD.exec(previous.text)?.[0] ?? ''
      if (tail.length > 0) {
        const kept = previous.text.slice(0, previous.text.length - tail.length)
        out.pop()
        if (kept.length > 0) out.push({ ...previous, text: kept })
        saved.push(marked(previous, tail, 'delete'))
        device.push(marked(previous, tail, 'insert'))
      }
    }

    // The change, and to the right every shared piece of a word it ends inside.
    let rest: Leaf | null = null
    while (index < children.length) {
      const next = children[index]
      if (isOneSided(next)) {
        push(next)
        index += 1
        continue
      }
      const last = device.at(-1)?.text ?? ''
      const lastSaved = saved.at(-1)?.text ?? ''
      const endsInWord = WORD_CHAR.test(last.slice(-1)) || WORD_CHAR.test(lastSaved.slice(-1))
      if (!isLeaf(next) || opOf(next) === 'update' || !endsInWord) break
      const head = LEADING_WORD.exec(next.text)?.[0] ?? ''
      if (head.length === 0) break
      saved.push(marked(next, head, 'delete'))
      device.push(marked(next, head, 'insert'))
      index += 1
      if (head.length < next.text.length) {
        rest = { ...next, text: next.text.slice(head.length) }
        break
      }
    }

    out.push(...(mergeSide(saved) as Descendant[]), ...(mergeSide(device) as Descendant[]))
    if (rest) out.push(rest)
  }
  return out
}

/** Joins neighbouring leaves of one side that carry the same marks. */
function mergeSide(leaves: Leaf[]): Leaf[] {
  const merged: Leaf[] = []
  for (const leaf of leaves) {
    const previous = merged.at(-1)
    if (previous && sameMarks(previous, leaf)) {
      merged[merged.length - 1] = { ...previous, text: previous.text + leaf.text }
    } else {
      merged.push(leaf)
    }
  }
  return merged
}

function sameMarks(a: Leaf, b: Leaf): boolean {
  const { text: _a, ...left } = a
  const { text: _b, ...right } = b
  return jsonEqual(left, right)
}

/**
 * The text of each top-level block as one side has it: the saved copy's skips what is marked
 * `insert`, this device's what is marked `delete`. For the property test, and for the word counts
 * the dialog shows when the comparison is unavailable.
 */
export function sideText(nodes: readonly unknown[], side: DiffSide): string[] {
  const skip = side === 'saved' ? 'insert' : 'delete'
  const text = (node: unknown): string => {
    if (typeof node !== 'object' || node === null) return ''
    if (opOf(node) === skip) return ''
    if (isLeaf(node)) return node.text
    const children = (node as { children?: unknown }).children
    return Array.isArray(children) ? children.map(text).join('') : ''
  }
  return nodes.filter((node) => opOf(node as DiffMark) !== skip).map(text)
}
