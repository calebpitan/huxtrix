/**
 * The key tRPC gives `draft.list` with no input, written out: the server's prefetch must put the
 * list under it and the browser's `useDraftList` must read it, so a test of each side pins it.
 */
export const DRAFT_LIST_KEY = [['draft', 'list'], { type: 'query' }] as const
