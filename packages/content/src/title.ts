import type { ReadableBlock, ReadableNode } from './body/types'

/** Characters of a short post's text in its tab title. */
export const SHORT_POST_TITLE_LENGTH = 60

const SITE = 'Huxtrix'

/**
 * The tab title of a short post, which has no title of its own:
 * `<author name>: “<first 60 characters of its text>” — Huxtrix`. Whitespace is collapsed, and
 * the text is cut on a code point, never inside one, with `…` when cut. A post with no text is
 * `Post by <author name> — Huxtrix`. Compute it only for a viewer allowed to read the post.
 */
export function shortPostTitle(authorName: string, text: string): string {
  const collapsed = text.replace(/\s+/g, ' ').trim()
  if (collapsed === '') return `Post by ${authorName} — ${SITE}`

  const points = Array.from(collapsed)
  const cut = points.length > SHORT_POST_TITLE_LENGTH
  const shown = cut ? `${points.slice(0, SHORT_POST_TITLE_LENGTH).join('').trimEnd()}…` : collapsed
  return `${authorName}: “${shown}” — ${SITE}`
}

/**
 * The text of a readable body, its blocks separated by a space, stopping once `limit` characters
 * are collected. Equations are left out.
 */
export function readableText(nodes: ReadableBlock[], limit = 1_000): string {
  const parts: string[] = []
  let length = 0
  const stack: ReadableNode[] = [...nodes].reverse()
  while (stack.length > 0 && length < limit) {
    const node = stack.pop()
    if (!node) break
    if (!('type' in node)) {
      parts.push(node.text)
      length += node.text.length
      continue
    }
    if (node.type === 'equation' || node.type === 'inline_equation' || node.type === 'img') continue
    const children = node.children as ReadableNode[]
    if (node.type !== 'a') {
      parts.push(' ')
    }
    for (let i = children.length - 1; i >= 0; i--) {
      const child = children[i]
      if (child) stack.push(child)
    }
  }
  return parts.join('')
}
