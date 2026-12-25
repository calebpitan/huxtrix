// The conflict's choices (#72) with two tabs, each a store of its own, against the real API: the
// app's links and serialiser, the route handler, the router and Postgres. Commit mode.
import { DRAFT_LIMIT } from '@hux/content'
import { type Database, DraftModel, sql, ulid } from '@hux/datasource'
import { insertAsset, insertDraft, insertUser } from '@hux/datasource/testing'
import type { AppRouter, TRPCSession } from '@hux/trpc'
import { type FetchFunction, createAppLinks } from '@hux/trpc/react'
import { testSession } from '@hux/trpc/testing'
import { createTRPCClient } from '@trpc/client'

import { NextRequest } from 'next/server'
import { expect, onTestFinished, vi } from 'vitest'

import { test } from '../../../test/database'
import { POST } from '../../app/api/trpc/[trpc]/route'
import { keepBothOffer, readSavedCopy } from './conflict-copy'
import type { SaveRequest, SaveTransport } from './draft-save-queue'
import { DRAFT_SAVE_LIMITS, createDraftSaveTransport } from './draft-save-transport'
import { DraftStore } from './draft-store'
import { copyFromLoaded } from './loaded-draft'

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
type Client = ReturnType<typeof createTRPCClient<AppRouter>>

/** Signs a new author in; the client's network is the route handler. Saves are counted. */
async function signIn(db: Database) {
  state.database = db
  const author = await insertUser(db)
  state.session = testSession(author)
  onTestFinished(() => {
    state.session = null
  })
  const saves: SaveRequest[] = []
  const fetchImpl: FetchFunction = (input, init) => {
    const url = typeof input === 'string' || input instanceof URL ? input : input.url
    return POST(new NextRequest(new Request(new URL(url, ORIGIN), init)))
  }
  const client = createTRPCClient<AppRouter>({
    links: createAppLinks({ fetch: fetchImpl, url: `${ORIGIN}/api/trpc` }),
  })
  const real = createDraftSaveTransport(client)
  const transport: SaveTransport = {
    send: (request, options) => {
      saves.push(request)
      return real.send(request, options)
    },
  }
  return { client, transport, saves, authorId: author.id }
}

/** One tab: a store of its own over the shared transport. */
function tab(transport: SaveTransport) {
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

async function stored(client: Client, id: string) {
  const answer = await client.draft.get.query({ id })
  if (answer.status !== 'draft') throw new Error('The draft is not stored')
  return answer.draft
}

const paragraph = (text: string) => ({ type: 'p', children: [{ text }] })
const editorBody = (text: string) => JSON.stringify([paragraph(text)])

/** Tabs A and B open the stored draft; A saves first, then B's save meets A's. */
async function twoTabs(db: Database) {
  const signedIn = await signIn(db)
  const { client, transport, authorId } = signedIn
  const draft = await insertDraft(db, authorId, { title: 'Shared', body: [paragraph('Start')] })
  const loaded = copyFromLoaded(await stored(client, draft.id))
  const a = tab(transport).open(draft.id, loaded)
  const b = tab(transport).open(draft.id, loaded)

  a.updateDraft({ title: 'From A' })
  a.setContent(editorBody('Written in A'))
  await expect(a.flush()).resolves.toMatchObject({ ok: true })

  b.updateDraft({ subtitle: 'From B' })
  b.setContent(editorBody('Written in B'))
  await expect(b.flush()).resolves.toEqual({ ok: false, reason: 'stopped', stop: 'conflict' })
  const copy = readSavedCopy(b.getSnapshot().save?.conflict)
  if (!copy) throw new Error('No saved copy')
  return { ...signedIn, draft, a, b, copy }
}

test('two tabs: the second meets the first, and the first tab’s text stays on the server', async ({
  db,
}) => {
  const { client, draft, b, copy, saves } = await twoTabs(db)

  expect(copy).toMatchObject({ revision: 2, title: 'From A', body: [paragraph('Written in A')] })
  expect(b.getSnapshot().save).toMatchObject({ phase: 'stopped', reason: 'conflict' })
  expect(await stored(client, draft.id)).toMatchObject({
    revision: 2,
    title: 'From A',
    subtitle: '',
    body: [paragraph('Written in A')],
  })

  // While it stands, B sends nothing.
  b.updateDraft({ title: 'Still typing in B' })
  await expect(b.flush()).resolves.toMatchObject({ ok: false, reason: 'stopped' })
  expect(saves).toHaveLength(2)
})

test('Keep this version: the server holds B’s content, and A meets it on its next save', async ({
  db,
}) => {
  const { client, draft, a, b, copy } = await twoTabs(db)

  await expect(b.keepThisVersion(copy)).resolves.toEqual({ ok: true })
  // B's version whole: its title too, which B never changed, not A's.
  expect(await stored(client, draft.id)).toMatchObject({
    revision: 3,
    title: 'Shared',
    subtitle: 'From B',
    body: [paragraph('Written in B')],
  })

  a.updateDraft({ title: 'A again' })
  await expect(a.flush()).resolves.toEqual({ ok: false, reason: 'stopped', stop: 'conflict' })
  expect(readSavedCopy(a.getSnapshot().save?.conflict)).toMatchObject({ revision: 3 })
})

test('Use the saved copy: B shows A’s content, and typing saves normally', async ({ db }) => {
  const { client, draft, b, copy } = await twoTabs(db)

  await b.replaceWithCopy(copyFromLoaded(copy), copy.updatedAt)
  expect(b.getSnapshot().draft).toMatchObject({ title: 'From A', subtitle: '' })

  b.updateDraft({ subtitle: 'B, on the saved copy' })
  await expect(b.flush()).resolves.toMatchObject({ ok: true, revision: 3 })
  expect(await stored(client, draft.id)).toMatchObject({
    title: 'From A',
    subtitle: 'B, on the saved copy',
    body: [paragraph('Written in A')],
  })
})

/** B loaded the draft at revision 1; the row was saved since at 2 with a cover and an image. */
async function savedWithImages(db: Database) {
  const signedIn = await signIn(db)
  const { client, transport, authorId } = signedIn
  const ready = { status: 'ready' as const, width: 10, height: 10 }
  const cover = await insertAsset(db, authorId, { ...ready, key: `test/${ulid()}.png` })
  const draft = await insertDraft(db, authorId, { title: 'Notes', body: [paragraph('Start')] })
  const loaded = copyFromLoaded(await stored(client, draft.id))
  await db
    .update(DraftModel.table)
    .set({
      revision: 2,
      body: [
        paragraph('Saved elsewhere'),
        { type: 'img', assetId: cover.id, children: [{ text: '' }] },
      ],
      coverAssetId: cover.id,
    })
    .where(sql`${DraftModel.table.id} = ${draft.id}`)

  const store = tab(transport)
  const b = store.open(draft.id, loaded)
  b.updateDraft({ title: 'Notes, from B' })
  b.setContent(editorBody('Written in B'))
  await expect(b.flush()).resolves.toMatchObject({ ok: false, stop: 'conflict' })
  const copy = readSavedCopy(b.getSnapshot().save?.conflict)
  if (!copy) throw new Error('No saved copy')
  const offer = keepBothOffer(copy)
  if (!offer.offered) throw new Error('Keep both is not offered')
  expect(offer.withoutImages).toBe(true)
  return { ...signedIn, draft, store, b, copy, fields: offer.fields }
}

test('Keep both: this draft holds B’s content, a new draft the saved copy’s text, and both are listed', async ({
  db,
}) => {
  const { client, draft, store, b, copy, fields } = await savedWithImages(db)

  const result = await store.keepBoth(b, copy, fields)
  expect(result).toMatchObject({ ok: true })
  if (!result.ok || !result.copyId) throw new Error('No copy')
  // Keep both is done once the copy is saved; this version's save is the ordinary one after it.
  await expect(b.flush()).resolves.toMatchObject({ ok: true })

  expect(await stored(client, draft.id)).toMatchObject({
    revision: 3,
    title: 'Notes, from B',
    body: [paragraph('Written in B')],
  })
  expect(await stored(client, result.copyId)).toMatchObject({
    revision: 1,
    title: 'Copy of Notes',
    body: [paragraph('Saved elsewhere')],
    coverAssetId: null,
    media: [],
  })
  const listed = await client.draft.list.query()
  expect(listed.map((row) => row.title).sort()).toEqual(['Copy of Notes', 'Notes, from B'])
})

test('Keep both: a failed save of this version after the copy is the queue’s to retry, and makes no second copy', async ({
  db,
}) => {
  const { client, draft, store, b, copy, fields, transport } = await savedWithImages(db)
  // The next save of the original gets no answer once: step 2 fails, after step 1 landed.
  const send = transport.send.bind(transport)
  let failOnce = true
  transport.send = (request, options) => {
    if (request.id === draft.id && failOnce) {
      failOnce = false
      return Promise.resolve({ kind: 'retry' })
    }
    return send(request, options)
  }

  await expect(store.keepBoth(b, copy, fields)).resolves.toMatchObject({ ok: true })
  // The first try of this version got no answer: the queue sends it again, as any save.
  await expect(b.flush()).resolves.toMatchObject({ ok: true })
  expect(failOnce).toBe(false)

  const listed = await client.draft.list.query()
  expect(listed.filter((row) => row.title === 'Copy of Notes')).toHaveLength(1)
  expect(await stored(client, draft.id)).toMatchObject({ title: 'Notes, from B' })
})

test(`Keep both at ${DRAFT_LIMIT} drafts: step 1 is refused, and the original is untouched`, async ({
  db,
}) => {
  const { client, draft, store, b, copy, fields, authorId } = await savedWithImages(db)
  await db
    .insert(DraftModel.table)
    .values(Array.from({ length: DRAFT_LIMIT - 1 }, () => ({ id: ulid(), authorId })))

  await expect(store.keepBoth(b, copy, fields)).resolves.toEqual({
    ok: false,
    reason: 'stopped',
    stop: 'draft-limit-reached',
  })
  expect(await stored(client, draft.id)).toMatchObject({
    revision: 2,
    title: 'Notes',
    body: [paragraph('Saved elsewhere'), expect.objectContaining({ type: 'img' }) as unknown],
  })
  expect(b.getSnapshot().save).toMatchObject({ reason: 'conflict' })
})
