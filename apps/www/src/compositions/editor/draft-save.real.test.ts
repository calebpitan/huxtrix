// The save queue and its transport against the real API: the app's links and serialiser, the
// route handler, the router and Postgres. Commit mode, one author and one draft per test.
import { DRAFT_BODY_MAX_BYTES, DRAFT_BODY_MAX_DEPTH } from '@hux/content'
import { type Database, ulid } from '@hux/datasource'
import { insertUser } from '@hux/datasource/testing'
import type { AppRouter, TRPCSession } from '@hux/trpc'
import { type FetchFunction, createAppLinks } from '@hux/trpc/react'
import { testSession } from '@hux/trpc/testing'
import { createTRPCClient } from '@trpc/client'

import { NextRequest } from 'next/server'
import { expect, onTestFinished, vi } from 'vitest'

import { test } from '../../../test/database'
import { POST } from '../../app/api/trpc/[trpc]/route'
import { DraftSaveQueue, type SaveRequest } from './draft-save-queue'
import { DRAFT_SAVE_LIMITS, createDraftSaveTransport } from './draft-save-transport'
import { jsonDepth, utf8Length } from './saved-body'
import { NEW_DRAFT_FIELDS, type SavedFieldsWithoutBody } from './saved-fields'

// The route reads `database` and `auth` from these two modules; the test sets both.
const state = vi.hoisted(() => ({
  database: undefined as Database | undefined,
  session: null as TRPCSession | null,
}))

vi.mock('@/lib/datasource', () => ({
  get database() {
    if (!state.database) throw new Error('Set state.database before calling the route')
    return state.database
  },
}))

vi.mock('@/lib/auth/server', () => ({
  auth: () => Promise.resolve(state.session),
}))

const ORIGIN = 'http://127.0.0.1:3190'

/** Signs a new author in and returns a client whose network is the route handler. */
async function signIn(db: Database) {
  state.database = db
  // insertUser makes a unique username from the row's own ULID.
  const author = await insertUser(db)
  state.session = testSession(author)
  onTestFinished(() => {
    state.session = null
  })

  const requests: Request[] = []
  const fetchImpl: FetchFunction = (input, init) => {
    const url = typeof input === 'string' || input instanceof URL ? input : input.url
    const request = new Request(new URL(url, ORIGIN), init)
    requests.push(request.clone())
    return POST(new NextRequest(request))
  }
  const client = createTRPCClient<AppRouter>({
    links: createAppLinks({ fetch: fetchImpl, url: `${ORIGIN}/api/trpc` }),
  })
  return { client, transport: createDraftSaveTransport(client), requests }
}

/** A queue for a new draft over the real transport, with a source the test edits */
function newQueue(transport: ReturnType<typeof createDraftSaveTransport>, id = ulid()) {
  const { body: _body, ...fields } = NEW_DRAFT_FIELDS
  const source: { fields: SavedFieldsWithoutBody; body: unknown } = {
    fields: { ...fields },
    body: [],
  }
  let saveIds = 0
  const queue = new DraftSaveQueue({
    draftId: id,
    revision: 0,
    confirmed: { ...NEW_DRAFT_FIELDS },
    read: () => ({ fields: { ...source.fields }, body: source.body }),
    transport,
    env: {
      isOnline: () => true,
      onOnline: () => () => undefined,
      random: () => 0.5,
      newSaveId: () => {
        saveIds++
        return ulid()
      },
    },
    ...DRAFT_SAVE_LIMITS,
  })
  return { id, queue, source, saveIdsTaken: () => saveIds }
}

/** The draft as `draft.get` answers it to its author */
async function stored(client: ReturnType<typeof createTRPCClient<AppRouter>>, id: string) {
  const answer = await client.draft.get.query({ id })
  expect(answer.status).toBe('draft')
  return answer.status === 'draft' ? answer.draft : undefined
}

const paragraph = (text: string) => ({ type: 'p', children: [{ text }] })

/** A body of exactly `depth` levels, the body's own array counting as one */
function bodyOfDepth(depth: number) {
  // root array (1), then each block object and its children array (2 each), then the leaf (1).
  const blocks = Math.floor((depth - 2) / 2)
  let node: Record<string, unknown> =
    depth % 2 === 0 ? { text: 'deep' } : { text: 'deep', data: {} }
  for (let index = 0; index < blocks; index++) node = { type: 'blockquote', children: [node] }
  const body = [node]
  expect(jsonDepth(body)).toBe(depth)
  return body
}

/** A body whose JSON is exactly `bytes` UTF-8 bytes */
function bodyOfBytes(bytes: number) {
  const empty = utf8Length(JSON.stringify([paragraph('')]))
  const body = [paragraph('x'.repeat(bytes - empty))]
  expect(utf8Length(JSON.stringify(body))).toBe(bytes)
  return body
}

function request(id: string, changes: SaveRequest['changes']): SaveRequest {
  return { id, baseRevision: 0, saveId: ulid(), changes }
}

test('a first save sends every field, a later one only what changed, and both read back', async ({
  db,
}) => {
  const { client, transport } = await signIn(db)
  const { id, queue, source } = newQueue(transport)

  source.fields.title = 'First'
  source.body = [paragraph('Hello')]
  queue.markChanged('title')
  await expect(queue.flush()).resolves.toEqual({ ok: true })
  expect(queue.revision).toBe(1)

  source.fields.title = 'Second'
  queue.markChanged('title')
  await expect(queue.flush()).resolves.toEqual({ ok: true })
  expect(queue.revision).toBe(2)

  const draft = await stored(client, id)
  expect(draft).toMatchObject({
    id,
    revision: 2,
    type: 'article',
    title: 'Second',
    subtitle: '',
    body: [paragraph('Hello')],
    tags: [],
    visibility: 'everyone',
    rewardsEnabled: true,
  })
})

test('the identical request sent twice answers the same revision and writes once', async ({
  db,
}) => {
  const { client, transport } = await signIn(db)
  const id = ulid()
  const first = request(id, { title: 'Once', body: [paragraph('a')] })

  const answers = [
    await transport.send(first, { signal: new AbortController().signal }),
    await transport.send(first, { signal: new AbortController().signal }),
  ]
  expect(answers).toEqual([
    { kind: 'saved', id, revision: 1, created: true },
    { kind: 'saved', id, revision: 1, created: true },
  ])
  expect(await stored(client, id)).toMatchObject({ revision: 1, title: 'Once' })
})

test('a short post round-trips as type post', async ({ db }) => {
  const { client, transport } = await signIn(db)
  const { id, queue, source } = newQueue(transport)

  source.fields.type = 'post'
  source.body = [paragraph('A short post')]
  queue.markChanged('body')
  await expect(queue.flush()).resolves.toEqual({ ok: true })

  expect(await stored(client, id)).toMatchObject({
    type: 'post',
    body: [paragraph('A short post')],
  })
})

test(`a body of ${DRAFT_BODY_MAX_DEPTH} levels is saved; one more is stopped here and refused there`, async ({
  db,
}) => {
  const { transport, requests } = await signIn(db)

  const atLimit = newQueue(transport)
  atLimit.source.body = bodyOfDepth(DRAFT_BODY_MAX_DEPTH)
  atLimit.queue.markChanged('body')
  await expect(atLimit.queue.flush()).resolves.toEqual({ ok: true })

  const over = newQueue(transport)
  over.source.body = bodyOfDepth(DRAFT_BODY_MAX_DEPTH + 1)
  over.queue.markChanged('body')
  const sentBefore = requests.length
  await expect(over.queue.flush()).resolves.toEqual({ ok: false, reason: 'stopped' })
  expect(over.queue.getStatus()).toMatchObject({ phase: 'stopped', reason: 'draft-body-too-deep' })
  expect(requests).toHaveLength(sentBefore)
  expect(over.saveIdsTaken()).toBe(0)

  // Sent past the queue, the server refuses it with the same reason.
  const direct = await transport.send(
    request(over.id, {
      body: bodyOfDepth(DRAFT_BODY_MAX_DEPTH + 1) as SaveRequest['changes']['body'],
    }),
    { signal: new AbortController().signal },
  )
  expect(direct).toEqual({ kind: 'refused', reason: 'draft-body-too-deep' })
})

test(`a body of ${DRAFT_BODY_MAX_BYTES} bytes is saved; one byte more is stopped here and refused there`, async ({
  db,
}) => {
  const { transport, requests } = await signIn(db)

  const atLimit = newQueue(transport)
  atLimit.source.body = bodyOfBytes(DRAFT_BODY_MAX_BYTES)
  atLimit.queue.markChanged('body')
  await expect(atLimit.queue.flush()).resolves.toEqual({ ok: true })

  const over = newQueue(transport)
  over.source.body = bodyOfBytes(DRAFT_BODY_MAX_BYTES + 1)
  over.queue.markChanged('body')
  const sentBefore = requests.length
  await expect(over.queue.flush()).resolves.toEqual({ ok: false, reason: 'stopped' })
  expect(over.queue.getStatus()).toMatchObject({ phase: 'stopped', reason: 'draft-too-large' })
  expect(requests).toHaveLength(sentBefore)

  const direct = await transport.send(
    request(over.id, { body: bodyOfBytes(DRAFT_BODY_MAX_BYTES + 1) }),
    { signal: new AbortController().signal },
  )
  expect(direct).toEqual({ kind: 'refused', reason: 'draft-too-large' })
})
