import { countWords, platePlainText, readingMinutes } from '@hux/content'

import { KEYS } from 'platejs'

// Moved to `@hux/content`. These re-exports stay until the branches that import them from here
// merge; part C of #78 deletes them.
export { POST_GRAPHEME_LIMIT, countWords, graphemeCount, platePlainText } from '@hux/content'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

export function plainTextFromPlateBody(body: string | readonly unknown[]): string {
  if (typeof body !== 'string') return platePlainText(body)
  if (!body) return ''

  try {
    return platePlainText(JSON.parse(body) as unknown)
  } catch {
    return ''
  }
}

/** Whether a Plate value holds an image node anywhere. */
export function containsImage(node: unknown): boolean {
  if (Array.isArray(node)) return node.some(containsImage)
  if (!isRecord(node)) return false
  if (node.type === KEYS.img) return true
  if (Array.isArray(node.children)) return containsImage(node.children)
  return false
}

/** The article editor's body as the draft holds it: `''` for no text and no image. */
export function serializePlateBody(value: unknown): string {
  if (platePlainText(value).trim().length === 0 && !containsImage(value)) return ''
  return JSON.stringify(value)
}

export function draftWordCount(draft: {
  title: string
  subtitle: string
  body: string | readonly unknown[]
}): number {
  return countWords([draft.title, draft.subtitle, plainTextFromPlateBody(draft.body)].join('\n'))
}

/** The header's status line: the save status word, when there is one, then the counts. */
export function draftStatusLabel(statusWord: string | null, words: number): string {
  const parts: string[] = []
  if (statusWord) parts.push(statusWord)
  parts.push(words === 1 ? '1 word' : `${words} words`)

  const minutes = readingMinutes(words)
  if (minutes !== null) parts.push(`${minutes} min read`)

  return parts.join(' · ')
}
