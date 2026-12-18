import { DRAFT_BODY_MAX_BYTES } from '@hux/content'
import { type Database, ulid } from '@hux/datasource'
import { insertDraft, insertUser } from '@hux/datasource/testing'

import { describe, expect } from 'vitest'

import { test } from '../../../../test/database'
import {
  type TRPCResponse,
  TRPC_ENDPOINT,
  draftSave,
  readTRPCResponse,
  testAuth,
  testSession,
  trpcBatchRequest,
  trpcQueryRequest,
} from '../../../testing'
import { createTRPCFetchHandler } from '../../handler'
import { appRouter } from '../app'

// The draft procedures over HTTP, through the handler the route uses, in commit mode. Several
// cases send a request written by hand, as any client could, rather than what superjson writes.

async function handlerFor(db: Database, signedIn = true) {
  const user = await insertUser(db)
  const handler = createTRPCFetchHandler({
    endpoint: TRPC_ENDPOINT,
    router: appRouter,
    database: db,
    auth: testAuth(signedIn ? testSession(user) : null),
  })
  const send = async (request: Request): Promise<TRPCResponse> =>
    readTRPCResponse(await handler(request))
  return { user, send }
}

/** One `draft.save` POST whose encoded input (`{ json, meta }`) is written by hand. */
function rawSave(encoded: unknown): Request {
  return new Request(`http://localhost${TRPC_ENDPOINT}/draft.save?batch=1`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ 0: encoded }),
  })
}

function rawText(text: string): Request {
  return new Request(`http://localhost${TRPC_ENDPOINT}/draft.save?batch=1`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: text,
  })
}

/** A plain first save: proves the handler still serves after a refusal. */
async function expectNextSaveWorks(send: (request: Request) => Promise<TRPCResponse>) {
  const read = await send(trpcBatchRequest([{ path: 'draft.save', input: draftSave(ulid()) }]))
  expect(read.results).toMatchObject([{ ok: true, data: { status: 'saved' } }])
}

describe('draft.save over HTTP', () => {
  test('answers saved with savedAt as a Date, and get sends no hidden key', async ({ db }) => {
    const { send } = await handlerFor(db)
    const id = ulid()

    const saved = await send(
      trpcBatchRequest([{ path: 'draft.save', input: draftSave(id, { changes: { title: 'T' } }) }]),
    )
    const got = await send(trpcQueryRequest('draft.get', { id }))
    const listed = await send(trpcQueryRequest('draft.list'))

    expect(saved.results).toMatchObject([{ ok: true, data: { status: 'saved', revision: 1 } }])
    const [first] = saved.results
    expect(first?.ok && (first.data as { savedAt: unknown }).savedAt).toBeInstanceOf(Date)
    for (const read of [got, listed]) {
      expect(read.text).not.toMatch(/authorId|lastSaveId|postId|deletedAt|author_id/)
    }
  })

  test.for([
    ['a bigint', ['bigint'], '1'],
    ['a Date', ['Date'], '2026-12-17T00:00:00.000Z'],
    ['a map', ['map'], [['k', 'v']]],
    ['a set', ['set'], ['v']],
    ['undefined', ['undefined'], null],
  ] as const)(
    'refuses a body value marked as %s with 422 draft-body-invalid, never a 500',
    async ([, annotation, json], { db }) => {
      const { send } = await handlerFor(db)
      const input = draftSave(ulid(), { changes: { body: [{ type: 'p', v: json }] } })

      const read = await send(
        rawSave({ json: input, meta: { values: { 'changes.body.0.v': annotation } } }),
      )

      expect(read.status).toBe(422)
      expect(read.results).toMatchObject([
        { ok: false, error: { code: 'UNPROCESSABLE_CONTENT', reason: 'draft-body-invalid' } },
      ])
      await expectNextSaveWorks(send)
    },
  )

  test('a body with shared references saves as plain copies: no cycle, no 500', async ({ db }) => {
    const { send } = await handlerFor(db)
    const id = ulid()
    const input = draftSave(id, { changes: { body: [{ a: { b: null } }] } })

    const read = await send(
      rawSave({
        json: input,
        meta: { referentialEqualities: { 'changes.body.0.a': ['changes.body.0.a.b'] } },
      }),
    )

    expect(read.results).toMatchObject([{ ok: true, data: { status: 'saved' } }])
    const got = await send(trpcQueryRequest('draft.get', { id }))
    expect(got.results).toMatchObject([
      { ok: true, data: { status: 'draft', draft: { body: [{ a: { b: null } }] } } },
    ])
  })

  // The test's own timeout is what bounds it in time; the stored body is what shows the graph was
  // never built.
  test('a body that would double at every level, 40 levels deep, is stored as sent', async ({
    db,
  }) => {
    const { send } = await handlerFor(db)
    let node: unknown = null
    for (let level = 0; level < 40; level++) node = { l: node, r: null }
    const equalities: Record<string, string[]> = {}
    for (let level = 0; level < 39; level++) {
      const at = ['changes', 'body', '0', ...Array.from({ length: level }, () => 'l')]
      equalities[[...at, 'l'].join('.')] = [[...at, 'r'].join('.')]
    }
    const id = ulid()
    const input = draftSave(id, { changes: { body: [node as Record<string, unknown>] } })

    const read = await send(rawSave({ json: input, meta: { referentialEqualities: equalities } }))
    expect(read.results).toMatchObject([{ ok: true, data: { status: 'saved' } }])

    // Every `r` is still null: applied, the equalities would have made each one a copy of `l`.
    const got = await send(trpcQueryRequest('draft.get', { id }))
    expect(got.results).toMatchObject([{ ok: true, data: { draft: { body: [node] } } }])
  })

  test('a __proto__ key at depth 1 and deeper is dropped; Object.prototype stays clean', async ({
    db,
  }) => {
    const { send } = await handlerFor(db)
    const id = ulid()
    const input = JSON.stringify(draftSave(id)).replace(
      '"changes":{}',
      '"changes":{"body":[{"__proto__":{"x":1},"type":"p","children":[{"__proto__":{"y":1},"text":"t"}]}]}',
    )

    const read = await send(rawText(`{"0":{"json":${input}}}`))
    const got = await send(trpcQueryRequest('draft.get', { id }))

    expect(read.results).toMatchObject([{ ok: true, data: { status: 'saved' } }])
    expect(got.results).toMatchObject([
      {
        ok: true,
        data: { status: 'draft', draft: { body: [{ type: 'p', children: [{ text: 't' }] }] } },
      },
    ])
    expect(got.text).not.toContain('__proto__')
    expect(Object.prototype).not.toHaveProperty('x')
    expect(Object.prototype).not.toHaveProperty('y')
  })

  test('a body over its cap is 413 draft-too-large; a request over twice that is request-too-large', async ({
    db,
  }) => {
    const { send } = await handlerFor(db)
    const body = (bytes: number) => [{ t: 'a'.repeat(bytes) }]

    const large = await send(
      trpcBatchRequest([
        {
          path: 'draft.save',
          input: draftSave(ulid(), { changes: { body: body(DRAFT_BODY_MAX_BYTES) } }),
        },
      ]),
    )
    const huge = await send(
      trpcBatchRequest([
        {
          path: 'draft.save',
          input: draftSave(ulid(), { changes: { body: body(2 * DRAFT_BODY_MAX_BYTES) } }),
        },
      ]),
    )

    expect(large.status).toBe(413)
    expect(large.results).toMatchObject([{ ok: false, error: { reason: 'draft-too-large' } }])
    expect(huge.status).toBe(413)
    expect(huge.results).toMatchObject([{ ok: false, error: { reason: 'request-too-large' } }])
  })

  test('a batch of a good save and a six-tag save answers 207, each with its own result', async ({
    db,
  }) => {
    const { send } = await handlerFor(db)

    const read = await send(
      trpcBatchRequest([
        { path: 'draft.save', input: draftSave(ulid()) },
        {
          path: 'draft.save',
          input: draftSave(ulid(), { changes: { tags: ['a', 'b', 'c', 'd', 'e', 'f'] } }),
        },
      ]),
    )

    expect(read.status).toBe(207)
    expect(read.results).toMatchObject([
      { ok: true, data: { status: 'saved' } },
      { ok: false, error: { code: 'BAD_REQUEST', reason: null } },
    ])
  })

  test("another author's draft is 404 draft-not-found over HTTP", async ({ db }) => {
    const { send } = await handlerFor(db)
    const owner = await insertUser(db)
    const draft = await insertDraft(db, owner.id)

    const read = await send(trpcQueryRequest('draft.get', { id: draft.id }))

    expect(read.status).toBe(404)
    expect(read.results).toMatchObject([{ ok: false, error: { reason: 'draft-not-found' } }])
  })

  test.for(['draft.get', 'draft.list', 'draft.save', 'draft.delete'] as const)(
    'signed out, %s answers 401',
    async (path, { db }) => {
      const { send } = await handlerFor(db, false)
      const request =
        path === 'draft.save'
          ? trpcBatchRequest([{ path, input: draftSave(ulid()) }])
          : path === 'draft.delete'
            ? trpcBatchRequest([{ path, input: { id: ulid() } }])
            : trpcQueryRequest(path, path === 'draft.get' ? { id: ulid() } : undefined)

      expect((await send(request)).status).toBe(401)
    },
  )
})
