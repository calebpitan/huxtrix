import { BODY_FORMAT } from '../limits'
import { POST_GRAPHEME_LIMIT, graphemeCount, platePlainText } from '../text'
import {
  EQUATION_MAX_COUNT,
  EQUATION_MAX_LENGTH,
  EQUATION_MAX_POST,
  PUBLISH_MAX_DEPTH,
  READABLE_MAX_NODES,
} from './limits'
import { isPublishableUrl } from './link'
import { isOpenableBody } from './openable'
import {
  BODY_ELEMENT_KEYS,
  BODY_MARKS,
  BODY_NODES,
  type BodyChildren,
  type BodyKeySpec,
  type BodyNodeSpec,
  isBodyNodeType,
} from './schema'

/** Why publish refuses a body. Each is a reason the app shows its own text for. */
export const BODY_PROBLEM_REASONS = [
  'body-empty',
  'body-unreadable',
  'body-unsupported-block',
  'body-has-suggestions',
  'body-link-invalid',
  'body-too-deep',
  'body-too-long',
  'body-equation-too-long',
  'body-too-many-equations',
  'image-not-usable',
  'post-too-long',
  'post-body-not-short',
] as const

export type BodyProblemReason = (typeof BODY_PROBLEM_REASONS)[number]

/**
 * The block a `body-unsupported-block` names. A closed list: a stored type is never echoed back.
 * `other` is anything this list does not name.
 */
export const UNSUPPORTED_BLOCKS = [
  'toggle',
  'callout',
  'toc',
  'columns',
  'date',
  'list',
  'table',
  'embed',
  'heading',
  'other',
] as const

export type UnsupportedBlock = (typeof UNSUPPORTED_BLOCKS)[number]

/**
 * One problem, with the index path of the node it concerns: `[2, 0]` is the first child of the
 * third top-level block, `[]` the body as a whole. The server sends the codes only; the editor
 * runs the same check on its own value to point at the node.
 */
export interface BodyProblem {
  reason: BodyProblemReason
  block?: UnsupportedBlock
  path: number[]
}

export interface PublishableBodyCheck {
  /** In document order, the node problems first (at most {@link BODY_PROBLEM_LIMIT}), then the budgets */
  problems: BodyProblem[]
  /** The asset ids of the body's well-formed images, in document order, each once */
  imageIds: string[]
}

export type PublishKind = 'article' | 'post'

export interface PublishableBodyOptions {
  kind: PublishKind
  /** A short post with a gallery may have no text */
  hasMedia: boolean
}

/** The most node problems one check reports. The budgets are reported beside them. */
export const BODY_PROBLEM_LIMIT = 100

type Rec = Record<string, unknown>

function isRecord(value: unknown): value is Rec {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Types an editor's menus can insert that no editor here registers, and the block each names. */
const KNOWN_UNSUPPORTED: Record<string, UnsupportedBlock> = {
  toggle: 'toggle',
  callout: 'callout',
  toc: 'toc',
  column_group: 'columns',
  column: 'columns',
  date: 'date',
  table: 'table',
  tr: 'table',
  td: 'table',
  th: 'table',
  media_embed: 'embed',
  video: 'embed',
  audio: 'embed',
  file: 'embed',
  placeholder: 'embed',
  h4: 'heading',
  h5: 'heading',
  h6: 'heading',
}

function unsupportedBlockOf(type: unknown): UnsupportedBlock {
  if (typeof type !== 'string' || !Object.hasOwn(KNOWN_UNSUPPORTED, type)) return 'other'
  return KNOWN_UNSUPPORTED[type] ?? 'other'
}

/** A suggestion an author left: the `suggestion` mark or key, or a `suggestion_<id>` key. */
/**
 * A node's keys as they are stored. A key set to `undefined` is not one: JSON drops it, so a saved
 * body never has it, and an editor's value has it only until it is saved (a link's `target`).
 */
function storedEntries(node: Rec): [string, unknown][] {
  return Object.entries(node).filter(([, value]) => value !== undefined)
}

function storedKeys(node: Rec): string[] {
  return storedEntries(node).map(([key]) => key)
}

function hasSuggestion(node: Rec): boolean {
  return storedKeys(node).some((key) => key === 'suggestion' || key.startsWith('suggestion_'))
}

/** Characters that leave nothing to read: whitespace, and the zero-width ones `\s` misses. */
const BLANK = /^[\s\u200B-\u200D\u2060\uFEFF]*$/u

function isBlank(text: string): boolean {
  return BLANK.test(text)
}

function valueFits(value: unknown, spec: BodyKeySpec): boolean {
  if (spec.value === 'boolean') return typeof value === 'boolean'
  if (typeof value !== 'string') return false
  return spec.value === 'string' || value.length > 0
}

/** The empty text leaf a void element holds. */
function isEmptyLeaf(value: unknown): boolean {
  return isRecord(value) && value.text === '' && storedKeys(value).length === 1
}

interface Entry {
  node: unknown
  path: number[]
  /** Elements above and including this node */
  depth: number
  /** What the parent allows here */
  allowed: BodyChildren | 'top'
  /** The parent's type, `''` at the top */
  parent: string
}

class Check {
  readonly problems: BodyProblem[] = []
  readonly imageIds: string[] = []
  #seen = new Set<string>()
  #budget: BodyProblem[] = []
  #nodes = 0
  #equations = 0
  #equationChars = 0
  #tooDeep = false
  #readable = false

  add(reason: BodyProblemReason, path: number[], block?: UnsupportedBlock) {
    if (this.problems.length >= BODY_PROBLEM_LIMIT) return
    this.problems.push(block === undefined ? { reason, path } : { reason, block, path })
  }

  #once(reason: BodyProblemReason, path: number[]) {
    if (this.#budget.some((problem) => problem.reason === reason)) return
    this.#budget.push({ reason, path })
  }

  run(body: unknown[]): BodyProblem[] {
    const stack: Entry[] = []
    for (let i = body.length - 1; i >= 0; i--) {
      stack.push({ node: body[i], path: [i], depth: 1, allowed: 'top', parent: '' })
    }

    while (stack.length > 0) {
      const entry = stack.pop()
      if (!entry) break
      this.#nodes++
      if (this.#nodes > READABLE_MAX_NODES) this.#once('body-too-long', entry.path)
      this.#visit(entry, stack)
    }

    // Empty only when nothing else was found: a refused block may hold all the text there is.
    if (!this.#readable && this.problems.length === 0 && this.#budget.length === 0) {
      this.#once('body-empty', [])
    }
    return [...this.problems, ...this.#budget]
  }

  #visit(entry: Entry, stack: Entry[]) {
    const { node, path, depth, allowed } = entry
    if (!isRecord(node)) return this.add('body-unsupported-block', path, 'other')
    if (hasSuggestion(node)) return this.add('body-has-suggestions', path)

    if (typeof node.text === 'string' && node.children === undefined) return this.#leaf(node, entry)

    const type = node.type
    const isImage = type === 'img'
    const refuse = () =>
      isImage
        ? this.add('image-not-usable', path)
        : this.add('body-unsupported-block', path, unsupportedBlockOf(type))

    if (!isBodyNodeType(type)) {
      if (typeof node.listStyleType === 'string') {
        return this.add('body-unsupported-block', path, 'list')
      }
      return refuse()
    }

    const spec: BodyNodeSpec = BODY_NODES[type]
    if (!fitsPlace(type, spec, allowed)) return refuse()

    if (type === 'p' && node.listStyleType !== undefined) {
      return this.add('body-unsupported-block', path, 'list')
    }
    if (!this.#keysFit(node, spec)) {
      if (type === 'a') return this.add('body-link-invalid', path)
      return refuse()
    }

    const children = node.children
    if (!Array.isArray(children) || children.length === 0) return refuse()

    if (depth > PUBLISH_MAX_DEPTH) {
      if (!this.#tooDeep) this.#once('body-too-deep', path)
      this.#tooDeep = true
      return
    }

    switch (type) {
      case 'a': {
        if (!isPublishableUrl(node.url)) return this.add('body-link-invalid', path)
        const text = children.map((child) => (isRecord(child) ? child.text : '')).join('')
        if (typeof text !== 'string' || text === '') return this.add('body-link-invalid', path)
        break
      }
      case 'img': {
        if (children.length !== 1 || !isEmptyLeaf(children[0])) return refuse()
        const id = node.assetId as string
        if (!this.#seen.has(id)) {
          this.#seen.add(id)
          this.imageIds.push(id)
        }
        this.#readable = true
        this.#nodes++
        return
      }
      case 'equation':
      case 'inline_equation': {
        if (children.length !== 1 || !isEmptyLeaf(children[0])) return refuse()
        const tex = node.texExpression as string
        if (tex.length > EQUATION_MAX_LENGTH) this.add('body-equation-too-long', path)
        this.#equations++
        this.#equationChars += tex.length
        if (this.#equations > EQUATION_MAX_COUNT || this.#equationChars > EQUATION_MAX_POST) {
          this.#once('body-too-many-equations', path)
        }
        if (!isBlank(tex)) this.#readable = true
        this.#nodes++
        return
      }
      case 'hr': {
        if (children.length !== 1 || !isEmptyLeaf(children[0])) return refuse()
        this.#nodes++
        return
      }
      case 'li': {
        // A task list's item may be checked; any other list's item may not say so.
        if (node.checked !== undefined && entry.parent !== 'taskList') return refuse()
        break
      }
    }

    for (let i = children.length - 1; i >= 0; i--) {
      stack.push({
        node: children[i],
        path: [...path, i],
        depth: depth + 1,
        allowed: spec.children,
        parent: type,
      })
    }
  }

  #keysFit(node: Rec, spec: BodyNodeSpec): boolean {
    for (const [key, value] of storedEntries(node)) {
      if (key === 'type' || key === 'children') continue
      if (BODY_ELEMENT_KEYS.includes(key)) {
        if (typeof value !== 'string') return false
        continue
      }
      const keySpec = Object.hasOwn(spec.keys, key)
        ? (spec.keys as Record<string, BodyKeySpec>)[key]
        : undefined
      if (!keySpec || !valueFits(value, keySpec)) return false
    }
    for (const [key, keySpec] of Object.entries(spec.keys as Record<string, BodyKeySpec>)) {
      if (keySpec.required && node[key] === undefined) return false
    }
    return true
  }

  #leaf(leaf: Rec, entry: Entry) {
    const { path, allowed } = entry
    if (
      allowed === 'top' ||
      allowed === 'blocks' ||
      allowed === 'empty' ||
      Array.isArray(allowed)
    ) {
      return this.add('body-unsupported-block', path, 'other')
    }
    for (const [key, value] of storedEntries(leaf)) {
      if (key === 'text') continue
      if (!(BODY_MARKS as readonly string[]).includes(key) || typeof value !== 'boolean') {
        return this.add('body-unsupported-block', path, 'other')
      }
    }
    if (!isBlank(leaf.text as string)) this.#readable = true
  }
}

/** Whether a node of `type` may stand where its parent allows `allowed`. */
function fitsPlace(type: string, spec: BodyNodeSpec, allowed: BodyChildren | 'top'): boolean {
  if (allowed === 'top' || allowed === 'blocks') return spec.role === 'block'
  if (allowed === 'inline') return spec.role === 'inline'
  if (allowed === 'text' || allowed === 'empty') return false
  return allowed.includes(type)
}

/** The short post composer's one paragraph: text with the code mark, and links, as it writes them. */
function isComposerShape(body: unknown[]): boolean {
  if (body.length === 0) return true
  if (body.length !== 1) return false
  const paragraph = body[0]
  if (!isRecord(paragraph) || paragraph.type !== 'p') return false
  if (!onlyKeys(paragraph, ['type', 'children', 'id'])) return false
  if (!Array.isArray(paragraph.children)) return false

  return paragraph.children.every((child) => {
    if (!isRecord(child)) return false
    if (typeof child.text === 'string') return isComposerLeaf(child)
    if (child.type !== 'a' || !onlyKeys(child, ['type', 'children', 'id', 'url', 'target']))
      return false
    return Array.isArray(child.children) && child.children.every(isComposerLeaf)
  })
}

function isComposerLeaf(value: unknown): boolean {
  return isRecord(value) && typeof value.text === 'string' && onlyKeys(value, ['text', 'code'])
}

function onlyKeys(node: Rec, keys: readonly string[]): boolean {
  return storedKeys(node).every((key) => keys.includes(key))
}

/**
 * Whether publish may store `body` as it is, and what the reader would then show from it. Publish
 * never rewrites a body: it stores the draft's body as written, or refuses. So this answers
 * problems only, each with the path of its node, every one of them rather than the first, in a
 * fixed order: the same body always gives the same list.
 *
 * - A body format this code does not know, or a shape the editor cannot open, is `body-unreadable`
 *   and nothing else.
 * - A short post must be the composer's one paragraph (`post-body-not-short`, and nothing else) of
 *   at most {@link POST_GRAPHEME_LIMIT} characters, as the composer counts them.
 * - Every node must be in the body table (`./schema`), in its place, with its keys and nothing
 *   more. A block the table does not hold is named (`body-unsupported-block`); every way an image
 *   is wrong is `image-not-usable`; a link the reader would show as text is `body-link-invalid`; a
 *   suggestion is `body-has-suggestions`.
 * - The reader's budgets that would cut or flatten the post refuse it: nesting, nodes, equations.
 *   Code over the colouring budget is drawn plain, and accepted.
 * - A body a reader would be shown nothing of is `body-empty`, unless it is a short post with a
 *   gallery.
 *
 * The images are checked for shape only; whether each is a usable asset is the server's to say,
 * from `imageIds`. Walks with a stack, so no body can overflow the call stack.
 */
export function checkPublishableBody(
  body: unknown,
  bodyFormat: number,
  options: PublishableBodyOptions,
): PublishableBodyCheck {
  if (bodyFormat !== BODY_FORMAT || !Array.isArray(body) || !isOpenableBody(body)) {
    return { problems: [{ reason: 'body-unreadable', path: [] }], imageIds: [] }
  }

  if (options.kind === 'post') {
    if (!isComposerShape(body)) {
      return { problems: [{ reason: 'post-body-not-short', path: [] }], imageIds: [] }
    }
  }

  const check = new Check()
  let problems = check.run(body)

  if (options.kind === 'post') {
    if (options.hasMedia) problems = problems.filter((problem) => problem.reason !== 'body-empty')
    if (graphemeCount(platePlainText(body)) > POST_GRAPHEME_LIMIT) {
      problems.push({ reason: 'post-too-long', path: [] })
    }
  }

  return { problems, imageIds: check.imageIds }
}
