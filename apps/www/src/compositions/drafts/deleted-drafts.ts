/**
 * The drafts this tab deleted. Next reuses a visited page's payload on the browser's Back and
 * Forward, and `router.refresh()` clears only the current route's, so `/create/<id>` of a deleted
 * draft can come back from the client cache with its old copy. The editor checks here first and
 * leaves for `/create/drafts` instead of showing it. Kept in the module, for the life of the tab.
 */
const deleted = new Set<string>()

export function markDraftDeleted(id: string) {
  deleted.add(id)
}

export function isDraftDeleted(id: string | null): boolean {
  return id !== null && deleted.has(id)
}

/** For tests: forget, as a fresh tab would. */
export function forgetDeletedDrafts() {
  deleted.clear()
}
