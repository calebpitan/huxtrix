import { KEEPALIVE_MAX_BYTES } from '../limits'

// The browser reads the budget from here: the package's root entry also holds the server.
export { KEEPALIVE_MAX_BYTES }

/** The `fetch` the links call: the global one, or one passed in. */
export type FetchFunction = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>

/**
 * A request sent with `keepalive` would take the page over its keepalive budget. Nothing was sent:
 * the caller may send the same request again without `keepalive`.
 */
export class KeepaliveBudgetError extends Error {
  override readonly name = 'KeepaliveBudgetError'

  constructor(
    /**
     * The encoded size of the request refused, or, when its length alone was over, that length: a
     * lower bound, since a string takes at least one byte per UTF-16 unit
     */
    readonly bytes: number,
    /** The keepalive bytes already in flight */
    readonly inFlightBytes: number,
  ) {
    super(`A keepalive request of ${bytes} bytes does not fit beside ${inFlightBytes} in flight`)
  }
}

const encoder = new TextEncoder()

/**
 * A `fetch` that sends every request with `keepalive`, so a request in flight when the tab closes
 * still completes, and keeps the page within the browser's keepalive budget: the bodies of the
 * keepalive requests in flight may total at most `budget` bytes. A request that would go over is
 * refused with {@link KeepaliveBudgetError} before anything is sent.
 *
 * The size is the UTF-8 length of the body string tRPC hands to `fetch`, the exact bytes sent. A
 * body that is not a string is not measured: it is refused, so it goes again as an ordinary request.
 */
export function createKeepaliveFetch(
  fetchImpl?: FetchFunction,
  budget: number = KEEPALIVE_MAX_BYTES,
): FetchFunction {
  let inFlightBytes = 0

  return async (input, init) => {
    const body = init?.body
    // A string takes at least one UTF-8 byte per UTF-16 unit, so one longer than the room left is
    // over without encoding it.
    if (typeof body === 'string' && body.length > budget - inFlightBytes) {
      throw new KeepaliveBudgetError(body.length, inFlightBytes)
    }
    const bytes =
      body === undefined || body === null
        ? 0
        : typeof body === 'string'
          ? encoder.encode(body).byteLength
          : Number.POSITIVE_INFINITY
    if (inFlightBytes + bytes > budget) throw new KeepaliveBudgetError(bytes, inFlightBytes)

    inFlightBytes += bytes
    try {
      // Read the global at call time, so a fetch replaced after the client was made is the one used.
      return await (fetchImpl ?? globalThis.fetch)(input, { ...init, keepalive: true })
    } finally {
      inFlightBytes -= bytes
    }
  }
}
