/**
 * The shapes a post body is reduced to before anyone draws it (`readableBody`). Each holds only
 * the keys its renderer reads: nothing an author stored beyond these reaches the page or the API.
 */

/** The marks a reader sees. Each is present only as the literal `true`. */
export const READABLE_MARKS = [
  'bold',
  'italic',
  'underline',
  'strikethrough',
  'code',
  'subscript',
  'superscript',
  'highlight',
  'kbd',
] as const

export type ReadableMark = (typeof READABLE_MARKS)[number]

export type ReadableText = { text: string } & Partial<Record<ReadableMark, true>>

/** An empty leaf, the one child of a void element. */
export interface EmptyText {
  text: ''
}

export interface ReadableLink {
  type: 'a'
  /** An absolute `http:`, `https:` or `mailto:` address */
  url: string
  children: ReadableText[]
}

export interface ReadableInlineEquation {
  type: 'inline_equation'
  texExpression: string
  children: [EmptyText]
}

export type ReadableInline = ReadableText | ReadableLink | ReadableInlineEquation

export interface ReadableParagraph {
  type: 'p'
  children: ReadableInline[]
}

/** `h1` to `h3` as the editor stores them; `h4` to `h6` are reduced to `h3`. */
export interface ReadableHeading {
  type: 'h1' | 'h2' | 'h3'
  children: ReadableInline[]
}

export interface ReadableBlockquote {
  type: 'blockquote'
  children: ReadableBlock[]
}

export interface ReadableHr {
  type: 'hr'
  children: [EmptyText]
}

export interface ReadableCodeLine {
  type: 'code_line'
  children: [{ text: string }]
}

export interface ReadableCodeBlock {
  type: 'code_block'
  /** Present only for a language the picker offers, within the highlight budget */
  lang?: string
  children: ReadableCodeLine[]
}

export interface ReadableEquation {
  type: 'equation'
  texExpression: string
  children: [EmptyText]
}

export interface ReadableListItemContent {
  type: 'lic'
  children: ReadableInline[]
}

export interface ReadableListItem {
  type: 'li'
  /** Only in a task list */
  checked?: boolean
  children: Array<ReadableListItemContent | ReadableList>
}

export interface ReadableList {
  type: 'ul' | 'ol' | 'taskList'
  children: ReadableListItem[]
}

/** A stored image the page can draw: the post's own `ready` asset. */
export interface ReadableImageSource {
  url: string
  width: number
  height: number
  animated: boolean
}

export type ReadableImageRef = ({ status: 'ready' } & ReadableImageSource) | { status: 'missing' }

/** One image, or a run of adjacent images drawn as a gallery. */
export interface ReadableImage {
  type: 'img'
  images: ReadableImageRef[]
  children: [EmptyText]
}

export type ReadableBlock =
  | ReadableParagraph
  | ReadableHeading
  | ReadableBlockquote
  | ReadableHr
  | ReadableCodeBlock
  | ReadableEquation
  | ReadableList
  | ReadableImage

export type ReadableNode =
  | ReadableBlock
  | ReadableInline
  | ReadableListItem
  | ReadableListItemContent
  | ReadableCodeLine

/**
 * A body ready to draw, or `unreadable` when it was written in a format this code does not know.
 * `truncated` is set when the body held more nodes than a page draws.
 */
export type ReadableBody =
  | { status: 'ok'; nodes: ReadableBlock[]; truncated: boolean }
  | { status: 'unreadable' }
