/**
 * The key tRPC gives `space.list` with no input, written out: the server's prefetch must put the
 * list under it and the browser's `useSpaces` must read it, so a test of each side pins it.
 */
export const SPACE_LIST_KEY = [['space', 'list'], { type: 'query' }] as const
