/**
 * Where `/create/drafts` was opened from inside the create pages, for its Back. A link to the page
 * (the panel's "View all", the unreadable notice's) remembers the address it was followed from; the
 * entry before `/create/drafts` in the tab's history is then that address, so Back goes there with
 * `router.back()`. Nothing remembered (the page was loaded or typed in) means there is nowhere in
 * the create pages to go back to, and Back opens `/create`.
 *
 * Kept in the module, for the tab: it outlives a visit to the page, so the browser's own Back into
 * `/create/drafts` from a draft opened there still leaves the same entry before it.
 */
let returnPath: string | null = null

export function rememberDraftsReturn(path: string) {
  returnPath = path
}

export function draftsReturnPath(): string | null {
  return returnPath
}

/** For tests: forget, as a fresh tab would. */
export function forgetDraftsReturn() {
  returnPath = null
}
