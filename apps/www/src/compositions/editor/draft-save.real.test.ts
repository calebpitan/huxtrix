// The save queue and its transport against the real API: the app's links and serialiser, the
// route handler, the router and Postgres. Commit mode, one author and one draft per test.
import { DRAFT_BODY_MAX_BYTES, DRAFT_BODY_MAX_DEPTH } from '@hux/content'
import { type Database, ulid } from '@hux/datasource'
import { insertAsset, insertDraft, insertPost, insertUser } from '@hux/datasource/testing'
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
import { DraftStore, initialDraft } from './draft-store'
import { copyFromLoaded } from './loaded-draft'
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
    { kind: 'saved', id, revision: 1, created: true, savedAt: expect.any(Date) as Date },
    { kind: 'saved', id, revision: 1, created: true, savedAt: expect.any(Date) as Date },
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
  await expect(over.queue.flush()).resolves.toEqual({
    ok: false,
    reason: 'stopped',
    stop: 'draft-body-too-deep',
  })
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
  await expect(over.queue.flush()).resolves.toEqual({
    ok: false,
    reason: 'stopped',
    stop: 'draft-too-large',
  })
  expect(over.queue.getStatus()).toMatchObject({ phase: 'stopped', reason: 'draft-too-large' })
  expect(requests).toHaveLength(sentBefore)

  const direct = await transport.send(
    request(over.id, { body: bodyOfBytes(DRAFT_BODY_MAX_BYTES + 1) }),
    { signal: new AbortController().signal },
  )
  expect(direct).toEqual({ kind: 'refused', reason: 'draft-too-large' })
})

/** A store saving over the real transport, as `DraftAutosave` sets it up */
function realStore(transport: ReturnType<typeof createDraftSaveTransport>) {
  const store = new DraftStore()
  store.enableSaving({
    transport,
    env: {
      isOnline: () => true,
      onOnline: () => () => undefined,
      random: () => 0.5,
      newSaveId: () => ulid(),
    },
    limits: DRAFT_SAVE_LIMITS,
    newDraftId: () => ulid(),
  })
  return store
}

/** The session copy of what `draft.get` answers, as the `/create/<id>` route loads it */
async function loadedCopy(client: ReturnType<typeof createTRPCClient<AppRouter>>, id: string) {
  const draft = await stored(client, id)
  if (!draft) throw new Error('The draft is not stored')
  return copyFromLoaded({
    id: draft.id,
    revision: draft.revision,
    type: draft.type,
    title: draft.title,
    subtitle: draft.subtitle,
    body: draft.body,
    bodyFormat: draft.bodyFormat,
    spaceId: draft.spaceId,
    tags: draft.tags,
    visibility: draft.visibility,
    rewardsEnabled: draft.rewardsEnabled,
    coverAssetId: draft.coverAssetId,
    media: draft.media,
    // Nothing here stores an image.
    images: { images: [], complete: true },
  })
}

const editorBody = (text: string) => JSON.stringify([paragraph(text)])

test('the store: the new draft is created at an id it minted, then updated there', async ({
  db,
}) => {
  const { client, transport } = await signIn(db)
  const store = realStore(transport)
  const session = store.open(null)

  session.updateDraft({ title: 'From the store' })
  session.setContent(editorBody('Typed in the editor'))
  await expect(store.flushAll()).resolves.toEqual({ ok: true })

  const id = session.getSnapshot().draftId
  expect(id).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/)
  if (!id) return
  expect(store.get(id)).toBe(session)
  expect(session.getSnapshot()).toMatchObject({ revision: 1, save: { phase: 'saved' } })

  session.updateDraft({ subtitle: 'Then a subtitle' })
  await expect(store.flushAll()).resolves.toEqual({ ok: true })
  expect(await stored(client, id)).toMatchObject({
    revision: 2,
    title: 'From the store',
    subtitle: 'Then a subtitle',
    body: [paragraph('Typed in the editor')],
  })
})

test('the store: a draft with a cover and a gallery keeps both while their new uploads are not ready', async ({
  db,
}) => {
  const { client, transport } = await signIn(db)
  const authorId = state.session?.user.id
  if (!authorId) throw new Error('No author')
  const ready = { status: 'ready' as const, width: 10, height: 10 }
  const cover = await insertAsset(db, authorId, { ...ready, key: `test/${ulid()}.png` })
  const image = await insertAsset(db, authorId, { ...ready, key: `test/${ulid()}.png` })
  const draft = await insertDraft(db, authorId, {
    title: 'With images',
    coverAssetId: cover.id,
    media: [image.id],
  })

  const store = realStore(transport)
  const session = store.open(draft.id, await loadedCopy(client, draft.id))
  session.updateDraft({
    title: 'Retitled',
    // Until a new cover has finished uploading, the saved draft keeps the old one.
    cover: { uploadId: 'up-cover', replaces: cover.id },
    media: [{ assetId: image.id }, { uploadId: 'up-one' }],
  })
  session.setContent(editorBody('New words'))
  await expect(store.flushAll()).resolves.toEqual({ ok: true })

  expect(await stored(client, draft.id)).toMatchObject({
    title: 'Retitled',
    body: [paragraph('New words')],
    coverAssetId: cover.id,
    media: [image.id],
  })
})

test('the store: a draft deleted elsewhere stops with draft-not-found and is not brought back', async ({
  db,
}) => {
  const { client, transport } = await signIn(db)
  const id = ulid()
  const store = realStore(transport)
  // The tab holds revision 1 of a draft the server no longer has.
  const session = store.open(id, {
    draft: { ...initialDraft, title: 'Held' },
    revision: 1,
    stored: { coverAssetId: null, media: [] },
    bodyIssue: null,
  })

  session.updateDraft({ title: 'Edited after the delete' })
  await expect(store.flushAll()).resolves.toEqual({
    ok: false,
    reason: 'stopped',
    stop: 'draft-not-found',
  })
  expect(session.getSnapshot().save).toMatchObject({ phase: 'stopped', reason: 'draft-not-found' })
  expect(await client.draft.get.query({ id })).toEqual({ status: 'none' })
})

test('the store: a draft published from its id stops with draft-published', async ({ db }) => {
  const { transport } = await signIn(db)
  const authorId = state.session?.user.id
  if (!authorId) throw new Error('No author')
  const id = ulid()
  await insertPost(db, authorId, { draftId: id })
  const store = realStore(transport)
  const session = store.open(id, {
    draft: { ...initialDraft, title: 'Held' },
    revision: 1,
    stored: { coverAssetId: null, media: [] },
    bodyIssue: null,
  })

  session.updateDraft({ title: 'Edited after publishing' })
  await expect(store.flushAll()).resolves.toEqual({
    ok: false,
    reason: 'stopped',
    stop: 'draft-published',
  })
  expect(session.getSnapshot().save).toMatchObject({ phase: 'stopped', reason: 'draft-published' })
})
