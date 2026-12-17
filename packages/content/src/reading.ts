/** Words a reader reads in a minute, for the read time an article shows. */
export const WORDS_PER_MINUTE = 200

/**
 * The read time of an article, in whole minutes, at least one. `null` for no words, so nothing is
 * shown. The editor's status line and the post page both use it.
 */
export function readingMinutes(words: number): number | null {
  if (!Number.isFinite(words) || words <= 0) return null
  return Math.max(1, Math.round(words / WORDS_PER_MINUTE))
}
