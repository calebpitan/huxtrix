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

/**
 * The most bytes of request bodies a page may have in flight with `keepalive`. Browsers allow 64 KiB
 * in all for one page (the Fetch standard's keepalive quota); a request over what is left fails at
 * once.
 *
 * What counts is the body tRPC hands to `fetch`. A keepalive call goes alone through `httpLink`, so
 * its body is superjson's serialisation of the input, `{"json": …}` for a plain JSON input, and
 * nothing more. Through the batch link the same call would be wrapped as `{"0":{"json": …}}`, six
 * bytes more (`{"0":` and the closing `}`); keepalive calls are never batched.
 */
export const KEEPALIVE_MAX_BYTES = 65_536
