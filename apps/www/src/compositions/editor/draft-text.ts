import { readingMinutes } from '@hux/content'

import { KEYS } from 'platejs'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

export function platePlainText(node: unknown): string {
  if (Array.isArray(node)) {
    const blocks = node.some((child) => isRecord(child) && typeof child.type === 'string')
    return node.map(platePlainText).join(blocks ? '\n' : '')
  }

  if (!isRecord(node)) return ''
  if (typeof node.text === 'string') return node.text
  if (Array.isArray(node.children)) return platePlainText(node.children)
  return ''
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

export const POST_GRAPHEME_LIMIT = 280

export function graphemeCount(text: string): number {
  if (!text) return 0
  const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
  return [...segmenter.segment(text)].length
}

export function countWords(text: string): number {
  const trimmed = text.trim()
  if (!trimmed) return 0
  return trimmed.split(/\s+/).length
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
