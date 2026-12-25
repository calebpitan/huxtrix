import { READABLE_MARKS, type ReadableMark } from './types'

/**
 * The one table of what a post body may hold: every node type the article editor and the short
 * post composer can write, with its place in the tree, its children, and its keys. The reader
 * (`readableBody`) draws from it, and publish (`checkPublishableBody`) accepts exactly what it
 * lists, so what an author publishes is what a reader is shown. A plugin added to an editor must
 * be added here, or publish refuses what it writes; `apps/www` walks the editors against this
 * table to catch that.
 */

/** Where a node sits: a top-level block, a node inside a line, or a part of another element. */
export type BodyNodeRole = 'block' | 'inline' | 'part'

/**
 * What an element may hold:
 * - `inline`: text leaves and inline elements, at least one;
 * - `text`: text leaves, at least one (a code line's marks are drawn as plain text);
 * - `empty`: exactly one empty text leaf (a void element);
 * - `blocks`: block elements, at least one;
 * - a list of types: elements of those types only, at least one.
 */
export type BodyChildren = 'inline' | 'text' | 'empty' | 'blocks' | readonly string[]

/** The value a key must hold: a string, a non-empty string, or a boolean. */
export type BodyKeyValue = 'string' | 'text' | 'boolean'

export interface BodyKeySpec {
  value: BodyKeyValue
  /** True when every node of the type must carry the key */
  required: boolean
}

export interface BodyNodeSpec {
  role: BodyNodeRole
  /** True for an element whose children Plate keeps as one empty text (an image, a rule) */
  void: boolean
  children: BodyChildren
  /** The keys of the type beyond `type`, `children` and {@link BODY_ELEMENT_KEYS}, all drawn */
  keys: Readonly<Record<string, BodyKeySpec>>
}

const required = (value: BodyKeyValue): BodyKeySpec => ({ value, required: true })
const optional = (value: BodyKeyValue): BodyKeySpec => ({ value, required: false })

/** The list types and the parts of a list. A list item holds its line, then nested lists. */
const LISTS = ['ul', 'ol', 'taskList'] as const
const list = (): BodyNodeSpec => ({ role: 'block', void: false, children: ['li'], keys: {} })
const line = (): BodyNodeSpec => ({ role: 'block', void: false, children: 'inline', keys: {} })

export const BODY_NODES = {
  p: line(),
  h1: line(),
  h2: line(),
  h3: line(),
  blockquote: { role: 'block', void: false, children: 'blocks', keys: {} },
  hr: { role: 'block', void: true, children: 'empty', keys: {} },
  img: { role: 'block', void: true, children: 'empty', keys: { assetId: required('text') } },
  code_block: {
    role: 'block',
    void: false,
    children: ['code_line'],
    keys: { lang: optional('string') },
  },
  code_line: { role: 'part', void: false, children: 'text', keys: {} },
  equation: {
    role: 'block',
    void: true,
    children: 'empty',
    keys: { texExpression: required('string') },
  },
  ul: list(),
  ol: list(),
  taskList: list(),
  li: {
    role: 'part',
    void: false,
    children: ['lic', ...LISTS],
    keys: { checked: optional('boolean') },
  },
  lic: { role: 'part', void: false, children: 'inline', keys: {} },
  a: {
    role: 'inline',
    void: false,
    children: 'text',
    // The editor writes `target` on every pasted link, and the link toolbar may. It is kept and
    // not drawn: how a link opens is the reader's choice, the same for every link.
    keys: { url: required('text'), target: optional('string') },
  },
  inline_equation: {
    role: 'inline',
    void: true,
    children: 'empty',
    keys: { texExpression: required('string') },
  },
} as const satisfies Record<string, BodyNodeSpec>

export type BodyNodeType = keyof typeof BODY_NODES

/**
 * Keys every element may carry that the reader does not draw: `id`, which Plate's node id plugin
 * writes on every element. Publish stores them as written.
 */
export const BODY_ELEMENT_KEYS: readonly string[] = ['id']

/** The marks a text leaf may carry, each as the literal `true`. A link's text carries them too. */
export const BODY_MARKS: readonly ReadableMark[] = READABLE_MARKS

/**
 * Types a stored post may hold that no editor writes today, which the reader still draws for posts
 * already stored: a date or a mention inside a line, and `h4` to `h6`. Publish refuses each.
 */
export const READER_ONLY_INLINE_TYPES: readonly string[] = ['date', 'mention']

export function isBodyNodeType(type: unknown): type is BodyNodeType {
  return typeof type === 'string' && Object.hasOwn(BODY_NODES, type)
}

/** The element types that sit inside a line, for the reader: the table's, then the reader's own. */
export const INLINE_TYPES: ReadonlySet<string> = new Set([
  ...Object.entries(BODY_NODES)
    .filter(([, spec]) => spec.role === 'inline')
    .map(([type]) => type),
  ...READER_ONLY_INLINE_TYPES,
])

/** The list types: those whose children are list items. */
export const LIST_TYPES: ReadonlySet<string> = new Set(LISTS)
