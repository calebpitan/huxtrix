// The transport with the app's real links and serialiser, against a fake network that answers
// the way the API's handler does.
import type { AppRouter } from '@hux/trpc'
import { type FetchFunction, KEEPALIVE_MAX_BYTES, createAppLinks } from '@hux/trpc/react'
import { createTRPCClient } from '@trpc/client'
import type { inferRouterInputs, inferRouterOutputs } from '@trpc/server'

import { describe, expect, expectTypeOf, test, vi } from 'vitest'

import { type SaveRequest, type StopReason, encodedRequestBytes } from './draft-save-queue'
import {
  DRAFT_SAVE_LIMITS,
  browserQueueEnv,
  classifySaveFailure,
  createDraftSaveTransport,
} from './draft-save-transport'
import { DRAFT_SAVE_BODY_LIMITS, toSavedBody, utf8Length } from './saved-body'

const ID = '01KCZZZZZZZZZZZZZZZZZZZZ00'
const SAVE_ID = '01KCZZZZZZZZZZZZZZZZZZZZ01'

/** One reply of the fake network: a tRPC result or error, and its HTTP status */
type Reply = { status: number; body: unknown } | { network: true } | { raw: string; status: number }

/** The server's `savedAt` in every saved reply, as the transport reads it back. */
const SAVED_AT = new Date('2026-12-17T00:00:00.000Z')

const savedReply = (revision: number): Reply => ({
  status: 200,
  body: {
    result: {
      data: {
        json: { status: 'saved', id: ID, revision, savedAt: '2026-12-17T00:00:00.000Z' },
        meta: { values: { savedAt: ['Date'] } },
      },
    },
  },
})

const errorReply = (status: number, code: string, reason: string | null): Reply => ({
  status,
  body: {
    error: {
      json: {
        message: 'refused',
        code: -32_000,
        data: { code, httpStatus: status, path: 'draft.save', reason },
      },
    },
  },
})

interface Sent {
  url: URL
  init: RequestInit | undefined
  body: string
}

function urlOf(input: RequestInfo | URL): URL {
  return new URL(typeof input === 'string' || input instanceof URL ? input : input.url)
}

/** A client on the app's links whose network answers each request with the next reply */
function harness(...replies: Reply[]) {
  const sent: Sent[] = []
  const fetchImpl = vi.fn<FetchFunction>((input, init) => {
    const url = urlOf(input)
    sent.push({ url, init, body: typeof init?.body === 'string' ? init.body : '' })
    const reply = replies.shift() ?? savedReply(1)
    if ('network' in reply) return Promise.reject(new TypeError('Failed to fetch'))
    if ('raw' in reply) {
      return Promise.resolve(
        new Response(reply.raw, { status: reply.status, headers: { 'content-type': 'text/html' } }),
      )
    }
    const batched = url.searchParams.get('batch') === '1'
    return Promise.resolve(
      new Response(JSON.stringify(batched ? [reply.body] : reply.body), {
        status: reply.status,
        headers: { 'content-type': 'application/json' },
      }),
    )
  })
  const client = createTRPCClient<AppRouter>({
    links: createAppLinks({ fetch: fetchImpl, url: 'http://127.0.0.1/api/trpc' }),
  })
  return { transport: createDraftSaveTransport(client), sent, fetchImpl }
}

function request(changes: SaveRequest['changes'] = { title: 'T' }, baseRevision = 3): SaveRequest {
  return Object.freeze({ id: ID, baseRevision, saveId: SAVE_ID, changes: Object.freeze(changes) })
}

const signal = () => new AbortController().signal

describe('the request on the wire', () => {
  test('is sent alone with keepalive, as {"json": request} with no meta: the size the queue measures', async () => {
    const saved = toSavedBody([{ type: 'p', children: [{ text: 'é 😀' }] }], DRAFT_SAVE_BODY_LIMITS)
    if (saved.kind !== 'body') throw new Error('expected a body')
    const sentRequest = request({ title: 'T', tags: ['a'], body: saved.value })

    const { transport, sent } = harness(savedReply(4))
    await transport.send(sentRequest, { signal: signal() })

    expect(sent).toHaveLength(1)
    expect(sent[0]?.url.pathname).toBe('/api/trpc/draft.save')
    expect(sent[0]?.init?.keepalive).toBe(true)
    expect(sent[0]?.body).toBe(JSON.stringify({ json: sentRequest }))
    expect(sent[0]?.body).not.toContain('"meta"')
    expect(utf8Length(sent[0]?.body ?? '')).toBe(encodedRequestBytes(sentRequest, saved))
  })

  test('over the keepalive budget, the same request goes once, as an ordinary request', async () => {
    const big = toSavedBody(
      [{ type: 'p', children: [{ text: 'x'.repeat(KEEPALIVE_MAX_BYTES) }] }],
      DRAFT_SAVE_BODY_LIMITS,
    )
    if (big.kind !== 'body') throw new Error('expected a body')
    const sentRequest = request({ body: big.value })

    const { transport, sent } = harness(savedReply(4))
    const outcome = await transport.send(sentRequest, { signal: signal() })

    expect(outcome).toEqual({
      kind: 'saved',
      id: ID,
      revision: 4,
      created: false,
      savedAt: SAVED_AT,
    })
    expect(sent).toHaveLength(1)
    expect(sent[0]?.init?.keepalive).toBeUndefined()
    expect(sent[0]?.body).toBe(JSON.stringify({ 0: { json: sentRequest } }))
  })

  test('the abort signal reaches the request; an aborted request is no answer', async () => {
    const controller = new AbortController()
    const { transport, fetchImpl } = harness()
    fetchImpl.mockImplementationOnce(
      (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          const abort = () => reject(new DOMException('Aborted', 'AbortError'))
          if (init?.signal?.aborted) abort()
          init?.signal?.addEventListener('abort', abort)
        }),
    )
    const outcome = transport.send(request(), { signal: controller.signal })
    await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(1))
    expect(fetchImpl.mock.calls[0]?.[1]?.signal?.aborted).toBe(false)
    controller.abort()
    expect(fetchImpl.mock.calls[0]?.[1]?.signal?.aborted).toBe(true)
    await expect(outcome).resolves.toEqual({ kind: 'retry' })
  })
})

describe('answers', () => {
  test('saved: the revision, and created for a first save', async () => {
    const { transport } = harness(savedReply(1), savedReply(5))
    await expect(transport.send(request({}, 0), { signal: signal() })).resolves.toEqual({
      kind: 'saved',
      id: ID,
      revision: 1,
      created: true,
      savedAt: SAVED_AT,
    })
    await expect(transport.send(request(), { signal: signal() })).resolves.toEqual({
      kind: 'saved',
      id: ID,
      revision: 5,
      created: false,
      savedAt: SAVED_AT,
    })
  })

  test('a conflict is a refusal that carries the stored copy', async () => {
    const draft = { id: ID, revision: 9, title: 'Elsewhere' }
    const { transport } = harness({
      status: 200,
      body: { result: { data: { json: { status: 'conflict', draft } } } },
    })
    await expect(transport.send(request(), { signal: signal() })).resolves.toEqual({
      kind: 'refused',
      reason: 'conflict',
      conflict: draft,
    })
  })
})

describe('failures', () => {
  test.each<[string, Reply]>([
    ['no network', { network: true }],
    ['500', errorReply(500, 'INTERNAL_SERVER_ERROR', null)],
    ['503', errorReply(503, 'SERVICE_UNAVAILABLE', null)],
    ['408', errorReply(408, 'TIMEOUT', null)],
    ['429', errorReply(429, 'TOO_MANY_REQUESTS', null)],
    ['499', errorReply(499, 'CLIENT_CLOSED_REQUEST', null)],
    ["a proxy's HTML page", { raw: '<html>Bad gateway</html>', status: 502 }],
  ])('%s is retried', async (_name, reply) => {
    const { transport } = harness(reply)
    await expect(transport.send(request(), { signal: signal() })).resolves.toEqual({
      kind: 'retry',
    })
  })

  test.each<[StopReason, Reply]>([
    ['signed-out', errorReply(401, 'UNAUTHORIZED', null)],
    ['draft-not-found', errorReply(404, 'NOT_FOUND', 'draft-not-found')],
    ['draft-published', errorReply(404, 'NOT_FOUND', 'draft-published')],
    ['draft-too-large', errorReply(413, 'PAYLOAD_TOO_LARGE', 'draft-too-large')],
    ['request-too-large', errorReply(413, 'PAYLOAD_TOO_LARGE', 'request-too-large')],
    ['draft-body-too-deep', errorReply(422, 'UNPROCESSABLE_CONTENT', 'draft-body-too-deep')],
    ['draft-body-invalid', errorReply(422, 'UNPROCESSABLE_CONTENT', 'draft-body-invalid')],
    ['draft-space-not-found', errorReply(422, 'UNPROCESSABLE_CONTENT', 'draft-space-not-found')],
    ['draft-image-not-usable', errorReply(422, 'UNPROCESSABLE_CONTENT', 'draft-image-not-usable')],
    ['draft-limit-reached', errorReply(422, 'UNPROCESSABLE_CONTENT', 'draft-limit-reached')],
    ['input-too-deep', errorReply(400, 'BAD_REQUEST', 'input-too-deep')],
    ['bad-input', errorReply(400, 'BAD_REQUEST', null)],
    ['bad-input', errorReply(409, 'CONFLICT', 'user-exists')],
  ])('stops with %s', async (reason, reply) => {
    const { transport } = harness(reply)
    await expect(transport.send(request(), { signal: signal() })).resolves.toEqual({
      kind: 'refused',
      reason,
    })
  })

  test('anything that is not a tRPC client error is retried', () => {
    expect(classifySaveFailure(new Error('x'))).toEqual({ kind: 'retry' })
    expect(classifySaveFailure('x')).toEqual({ kind: 'retry' })
  })
})

describe('the browser defaults', () => {
  test('save ids are distinct ULIDs', () => {
    const env = browserQueueEnv()
    const ids = new Set(Array.from({ length: 100 }, () => env.newSaveId()))
    expect(ids.size).toBe(100)
    for (const id of ids) expect(id).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/)
  })

  test('the limits are the shared ones', () => {
    expect(DRAFT_SAVE_LIMITS).toEqual({
      bodyLimits: { maxBytes: 1_000_000, maxDepth: 128 },
      keepaliveMaxBytes: 65_536,
    })
  })
})

describe('types against the router', () => {
  type SaveInput = inferRouterInputs<AppRouter>['draft']['save']
  type SaveOutput = inferRouterOutputs<AppRouter>['draft']['save']

  test("a request is draft.save's input, key for key", () => {
    expectTypeOf<SaveRequest>().toExtend<SaveInput>()
    expectTypeOf<keyof SaveRequest>().toEqualTypeOf<keyof SaveInput>()
    expectTypeOf<keyof SaveRequest['changes']>().toExtend<keyof SaveInput['changes']>()
  })

  test("the answers the transport reads are draft.save's output", () => {
    type Saved = Extract<SaveOutput, { status: 'saved' }>
    expectTypeOf<Saved['id']>().toEqualTypeOf<string>()
    expectTypeOf<Saved['revision']>().toEqualTypeOf<number>()
    expectTypeOf<SaveOutput['status']>().toEqualTypeOf<'saved' | 'conflict'>()
  })
})
