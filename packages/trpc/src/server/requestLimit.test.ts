import { DRAFT_BODY_MAX_BYTES } from '@hux/content'
import { TRPCError } from '@trpc/server'

import { describe, expect, test } from 'vitest'

import { REQUEST_MAX_BYTES, limitRequestBody } from './requestLimit'

const URL = 'http://localhost/api/trpc/x'

/** A body sent in chunks with no `content-length`, counting how many chunks were pulled. */
function chunkedRequest(chunks: number, chunkBytes: number) {
  let pulled = 0
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (pulled === chunks) return controller.close()
      pulled++
      controller.enqueue(new Uint8Array(chunkBytes).fill(97))
    },
  })
  const init: RequestInit & { duplex: 'half' } = { method: 'POST', body, duplex: 'half' }
  return { request: new Request(URL, init), pulled: () => pulled }
}

async function refusal(promise: Promise<unknown>) {
  const error = await promise.then(
    () => undefined,
    (reason: unknown) => reason,
  )
  expect(error).toBeInstanceOf(TRPCError)
  return error as TRPCError
}

test('the request cap is twice the draft body cap', () => {
  expect(REQUEST_MAX_BYTES).toBe(2 * DRAFT_BODY_MAX_BYTES)
})

describe('limitRequestBody', () => {
  test('passes a body at the cap through unchanged', async () => {
    const request = new Request(URL, { method: 'POST', body: 'a'.repeat(100) })
    expect(await limitRequestBody(request, 100).text()).toBe('a'.repeat(100))
  })

  test('refuses a body whose length is over the cap without reading it', async () => {
    let read = false
    // No queue to fill ahead, so `pull` runs only when someone reads.
    const body = new ReadableStream<Uint8Array>(
      {
        pull() {
          read = true
        },
      },
      { highWaterMark: 0 },
    )
    const init: RequestInit & { duplex: 'half' } = {
      method: 'POST',
      body,
      duplex: 'half',
      headers: { 'content-length': String(50_000_000) },
    }

    const error = await refusal(limitRequestBody(new Request(URL, init), 100).text())

    expect(error.code).toBe('PAYLOAD_TOO_LARGE')
    expect(error.cause).toMatchObject({ reason: 'request-too-large' })
    expect(read).toBe(false)
  })

  test('stops reading a streamed body at the first chunk past the cap', async () => {
    const { request, pulled } = chunkedRequest(1000, 64)

    const error = await refusal(limitRequestBody(request, 1000).text())

    expect(error.code).toBe('PAYLOAD_TOO_LARGE')
    // 16 chunks fill the cap, the 17th goes past it; the stream may have pulled a few ahead.
    expect(pulled()).toBeLessThan(25)
  })

  test('leaves a request with no body as it is', () => {
    const request = new Request(URL, { method: 'GET' })
    expect(limitRequestBody(request, 1)).toBe(request)
  })
})
