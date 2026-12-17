import { DRAFT_BODY_MAX_BYTES } from '@hux/content'
import { TRPCError } from '@trpc/server'

import { RequestTooLargeError } from './errors/request/too-large'

/**
 * The most bytes a request body may hold. tRPC's fetch adapter reads the whole body with
 * `req.text()` and sets no limit, so the handler sets one before tRPC sees the request. Twice the
 * draft body cap: room for JSON escaping, the other fields and a small batch, so a body between
 * one and two caps still reaches the use case and gets its own refusal.
 */
export const REQUEST_MAX_BYTES = 2 * DRAFT_BODY_MAX_BYTES

function tooLarge() {
  return new TRPCError({
    code: 'PAYLOAD_TOO_LARGE',
    message: 'This request is too large.',
    cause: new RequestTooLargeError(),
  })
}

/**
 * `req` with its body capped at `maxBytes`. A body whose `content-length` is over the cap is
 * refused without reading a byte of it. Any other body is counted as tRPC reads it, and the read
 * fails at the first byte past the cap, which cancels the rest. The failure is a `TRPCError`, so
 * tRPC answers every call in the request with `PAYLOAD_TOO_LARGE` and `request-too-large`.
 */
export function limitRequestBody(req: Request, maxBytes: number): Request {
  if (req.body === null) return req

  const declared = Number(req.headers.get('content-length') ?? Number.NaN)
  let body: ReadableStream<Uint8Array>
  if (Number.isFinite(declared) && declared > maxBytes) {
    body = new ReadableStream({
      start(controller) {
        controller.error(tooLarge())
      },
    })
  } else {
    let seen = 0
    body = req.body.pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          seen += chunk.byteLength
          if (seen > maxBytes) controller.error(tooLarge())
          else controller.enqueue(chunk)
        },
      }),
    )
  }

  // `duplex` is required by Node's fetch for a streamed body, and missing from the DOM types.
  const init: RequestInit & { duplex: 'half' } = {
    method: req.method,
    headers: req.headers,
    body,
    signal: req.signal,
    duplex: 'half',
  }
  return new Request(req.url, init)
}
