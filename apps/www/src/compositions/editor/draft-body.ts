/**
 * The body a draft holds in memory, in one of two forms:
 *
 * - The editor's value, as nodes: what the article editor and the post composer write on every
 *   change of the text (never on a cursor move). Held by reference, never serialised here: the
 *   save queue turns it into JSON when a save is due (`toSavedBody`), and readers walk the nodes.
 * - A string: the JSON of the nodes, or `''` for an empty body. A stored draft is loaded in this
 *   form, and tests and one-off writers (turning a post into an article) may write it.
 *
 * Every reader goes through the helpers below, so neither form is parsed or serialised per render.
 */
import { platePlainText } from './draft-text'
import { isEmptyBody } from './saved-body'

export type DraftBody = string | readonly unknown[]

/**
 * The body as nodes: the value itself, `[]` for `''`, the parsed nodes of a JSON string, or
 * `undefined` for a string that is not a JSON array (which no editor writes).
 */
export function draftBodyNodes(body: DraftBody): readonly unknown[] | undefined {
  if (typeof body !== 'string') return body
  if (body === '') return []
  try {
    const parsed: unknown = JSON.parse(body)
    return Array.isArray(parsed) ? parsed : undefined
  } catch {
    return undefined
  }
}

/** The body's plain text, block by block, for the counts and the excerpt. */
export function draftBodyText(body: DraftBody): string {
  const nodes = draftBodyNodes(body)
  return nodes ? platePlainText(nodes) : ''
}

/**
 * Whether two bodies are the same, for the unsaved check without a queue and for a publish
 * problem's body: by reference first, then block by block.
 */
export function draftBodiesEqual(a: DraftBody, b: DraftBody): boolean {
  if (a === b) return true
  const left = draftBodyNodes(a)
  const right = draftBodyNodes(b)
  if (left && right && isEmptyBody(left) && isEmptyBody(right)) return true
  if (!left || !right) return JSON.stringify(left ?? null) === JSON.stringify(right ?? null)
  if (left.length !== right.length) return false
  // The editor keeps every block it did not change by reference, so only the blocks typed in are
  // serialised, not the whole body.
  return left.every(
    (block, index) =>
      block === right[index] || JSON.stringify(block) === JSON.stringify(right[index]),
  )
}
