/**
 * Text measures shared by the editor in the browser and the API on the server, so a counter on
 * screen and a check at publish cannot disagree. Each walks its input without recursion.
 */

/** The most characters (grapheme clusters, as {@link graphemeCount} counts them) of a short post. */
export const POST_GRAPHEME_LIMIT = 280

const BLOCK_BREAK = Symbol('block break')

/**
 * The element types that sit inside a line of text. Every other element is a block. A link is the
 * one the short post composer writes: without this list a link made the paragraph's children count
 * as blocks, and each link added two newlines to the composer's count.
 */
export const INLINE_ELEMENT_TYPES: ReadonlySet<string> = new Set([
  'a',
  'inline_equation',
  'date',
  'mention',
])

function isBlockElement(value: unknown): boolean {
  return isRecord(value) && typeof value.type === 'string' && !INLINE_ELEMENT_TYPES.has(value.type)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

/**
 * The text of a Plate value or node: a leaf's `text`, an element's children in order. The members
 * of an array that holds a block (an element whose type is not in {@link INLINE_ELEMENT_TYPES})
 * are joined with a newline; inline children are joined with nothing. A value that is neither a
 * node nor an array is `''`.
 */
export function platePlainText(node: unknown): string {
  const parts: string[] = []
  const stack: unknown[] = [node]

  while (stack.length > 0) {
    const item = stack.pop()
    if (item === BLOCK_BREAK) {
      parts.push('\n')
      continue
    }
    if (Array.isArray(item)) {
      const blocks = item.some(isBlockElement)
      for (let i = item.length - 1; i >= 0; i--) {
        stack.push(item[i])
        if (blocks && i > 0) stack.push(BLOCK_BREAK)
      }
      continue
    }
    if (!isRecord(item)) continue
    if (typeof item.text === 'string') {
      parts.push(item.text)
      continue
    }
    if (Array.isArray(item.children)) stack.push(item.children)
  }

  return parts.join('')
}

const SEGMENTER = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

/**
 * Characters as a reader sees them: grapheme clusters, so an emoji made of several code points, a
 * flag, or a letter with combining accents is one. The short post composer and publish both count
 * with this.
 */
export function graphemeCount(text: string): number {
  if (!text) return 0
  let count = 0
  for (const segment of SEGMENTER.segment(text)) {
    void segment
    count++
  }
  return count
}

/** Words: the runs of non-whitespace in `text`. */
export function countWords(text: string): number {
  const trimmed = text.trim()
  if (!trimmed) return 0
  return trimmed.split(/\s+/).length
}
