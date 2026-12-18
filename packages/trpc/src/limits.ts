/**
 * Limits the browser client and the server share. No server code here: the client imports it.
 */

/**
 * The most calls in one batched request. The server's handler refuses a batch over it, and the
 * client's `httpBatchLink` splits a larger batch into several requests, so the app never meets the
 * refusal. The largest batch the app sends today is three calls (the create page:
 * `user.getByID`, `space.list`, `tag.suggest`); ten leaves room for the draft calls and more.
 */
export const TRPC_MAX_BATCH_SIZE = 10
