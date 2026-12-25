/**
 * The drafts this tab published, with where each post is. Next reuses a visited page's payload on
 * the browser's Back and Forward, so `/create/<id>` or `/create/<id>/publish` of a published draft
 * can come back from the client cache with its old copy. The editor and the publish step check
 * here first and go to the post instead (`published-draft-exit.ts`), as a deleted draft goes to the
 * drafts page (`deleted-drafts.ts`). Kept in the module, for the life of the tab.
 */
const published = new Map<string, string>()
const listeners = new Set<() => void>()

export function markDraftPublished(id: string, href: string) {
  published.set(id, href)
  for (const listener of [...listeners]) listener()
}

/** Where the post published from `id` is, or `null` when this tab published none from it. */
export function publishedPostHref(id: string | null): string | null {
  return id === null ? null : (published.get(id) ?? null)
}

/** Told after every `markDraftPublished`; returns the unsubscribe. */
export function subscribePublishedDrafts(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** For tests: forget, as a fresh tab would. */
export function forgetPublishedDrafts() {
  published.clear()
}
