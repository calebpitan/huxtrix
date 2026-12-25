import type { ReadableBlock } from './body/types'
import { EXCERPT_MAX_LENGTH } from './limits'
import { countWords } from './text'
import { readableText } from './title'

const WHITESPACE = /\s+/gu
const ELLIPSIS = '…'
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

function collapse(text: string): string {
  return text.replace(WHITESPACE, ' ').trim()
}

/**
 * `text` in at most {@link EXCERPT_MAX_LENGTH} code points, the length the database counts. A
 * longer text is cut on a grapheme boundary, never inside an emoji or a letter's marks, and ends
 * in `…`, which is counted.
 */
function clip(text: string): string {
  if (Array.from(text).length <= EXCERPT_MAX_LENGTH) return text
  const room = EXCERPT_MAX_LENGTH - 1
  let kept = ''
  let points = 0
  for (const { segment } of graphemes.segment(text)) {
    const length = Array.from(segment).length
    if (points + length > room) break
    kept += segment
    points += length
  }
  return `${kept.trimEnd()}${ELLIPSIS}`
}

/** The text a published post stores for search and its card: every block, equations left out. */
export function publishedBodyText(nodes: ReadableBlock[]): string {
  return collapse(readableText(nodes, Infinity))
}

export interface ExcerptSource {
  type: 'article' | 'post'
  subtitle: string
  nodes: ReadableBlock[]
}

/**
 * The excerpt a published post stores. An article's is its subtitle, or when it has none the first
 * top-level paragraph with text. A short post's is its text. Whitespace is collapsed, and the
 * result is clipped to {@link EXCERPT_MAX_LENGTH} code points.
 */
export function excerptOf({ type, subtitle, nodes }: ExcerptSource): string {
  if (type === 'post') return clip(publishedBodyText(nodes))

  const own = collapse(subtitle)
  if (own !== '') return clip(own)
  for (const block of nodes) {
    if (block.type !== 'p') continue
    const text = publishedBodyText([block])
    if (text !== '') return clip(text)
  }
  return ''
}

/** The word count a published post stores: the editor's status-line rule, over what is stored. */
export function publishedWordCount(title: string, subtitle: string, bodyText: string): number {
  return countWords([title, subtitle, bodyText].join('\n'))
}
