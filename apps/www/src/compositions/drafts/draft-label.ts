import type { DraftListItem } from './draft-list'

/**
 * What a row calls a draft: its title; "Untitled" for an article with none; "Short post" for a
 * short post, which has no title (`draft.list` sends `''`).
 */
export function draftLabel(draft: Pick<DraftListItem, 'type' | 'title'>): string {
  if (draft.type === 'post') return 'Short post'
  return draft.title.trim() || 'Untitled'
}

/** The label quoted when it is the author's title, for a sentence that names the draft. */
export function draftName(draft: Pick<DraftListItem, 'type' | 'title'>): string {
  if (draft.type === 'post') return 'this short post'
  const title = draft.title.trim()
  return title ? `“${title}”` : 'this untitled draft'
}
