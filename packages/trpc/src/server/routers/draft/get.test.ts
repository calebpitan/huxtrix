import { DRAFT_LIST_LIMIT, type DatabaseSession, sql, ulid } from '@hux/datasource'
import { insertDraft, insertPost, insertUser } from '@hux/datasource/testing'

import { describe, expect, onTestFinished } from 'vitest'

import { test } from '../../../../test/database'
import { createTestCaller, testSession } from '../../../testing'

async function callerFor(tx: DatabaseSession, user: Parameters<typeof testSession>[0] | null) {
  const { caller, dispose } = await createTestCaller({
    db: tx,
    session: user ? testSession(user) : null,
  })
  onTestFinished(dispose)
  return caller
}

const DRAFT_KEYS = [
  'body',
  'bodyFormat',
  'coverAssetId',
  'createdAt',
  'id',
  'media',
  'revision',
  'rewardsEnabled',
  'spaceId',
  'subtitle',
  'tags',
  'title',
  'type',
  'updatedAt',
  'visibility',
]

describe('draft.get', () => {
  test("answers the caller's draft with its revision, and only the keys an author may see", async ({
    tx,
  }) => {
    const user = await insertUser(tx)
    const body = [{ type: 'p', children: [{ text: 'Hi' }] }]
    const draft = await insertDraft(tx, user.id, {
      title: 'Mine',
      body,
      revision: 4,
      lastSaveId: 'secret-save',
    })
    const caller = await callerFor(tx, user)

    const result = await caller.draft.get({ id: draft.id })

    expect(result).toMatchObject({
      status: 'draft',
      draft: { id: draft.id, title: 'Mine', body, revision: 4 },
    })
    if (result.status !== 'draft') throw new Error('expected a draft')
    expect(Object.keys(result.draft).sort()).toEqual(DRAFT_KEYS)
  })

  test('answers published, with where the post is, once the caller published it', async ({
    tx,
  }) => {
    const user = await insertUser(tx)
    const id = ulid()
    const post = await insertPost(tx, user.id, { draftId: id, slug: null })
    const caller = await callerFor(tx, user)

    expect(await caller.draft.get({ id })).toEqual({
      status: 'published',
      post: { id: post.id, type: 'post', slug: null },
    })
  })

  test('answers none for an id nobody holds', async ({ tx }) => {
    const user = await insertUser(tx)
    const caller = await callerFor(tx, user)

    expect(await caller.draft.get({ id: ulid() })).toEqual({ status: 'none' })
  })

  test.for(['a draft', 'a published post'] as const)(
    'answers draft-not-found when another author holds the id as %s',
    async (held, { tx }) => {
      const owner = await insertUser(tx)
      const caller = await callerFor(tx, await insertUser(tx))
      const id =
        held === 'a draft'
          ? (await insertDraft(tx, owner.id)).id
          : (await insertPost(tx, owner.id)).draftId

      await expect(caller.draft.get({ id })).rejects.toMatchObject({
        code: 'NOT_FOUND',
        cause: { reason: 'draft-not-found' },
      })
    },
  )

  test.for([
    ['a malformed id', { id: 'nope' }],
    ['an author id', { id: ulid(), authorId: ulid() }],
  ] as const)('refuses %s as BAD_REQUEST', async ([, input], { tx }) => {
    const caller = await callerFor(tx, await insertUser(tx))
    await expect(caller.draft.get(input as never)).rejects.toMatchObject({ code: 'BAD_REQUEST' })
  })

  test("refuses the author's own id spelled in lower case as BAD_REQUEST", async ({ tx }) => {
    const user = await insertUser(tx)
    const draft = await insertDraft(tx, user.id)
    const caller = await callerFor(tx, user)

    await expect(caller.draft.get({ id: draft.id.toLowerCase() })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    })
  })
})

describe('draft.list', () => {
  test("lists only the caller's drafts, last edited first, four keys each", async ({ tx }) => {
    const user = await insertUser(tx)
    const other = await insertUser(tx)
    const day = (d: number) => new Date(`2026-12-0${d}T00:00:00Z`)
    const older = await insertDraft(tx, user.id, { title: 'Older', updatedAt: day(1) })
    const short = await insertDraft(tx, user.id, { type: 'post', updatedAt: day(3) })
    await insertDraft(tx, other.id, { updatedAt: day(5) })
    const caller = await callerFor(tx, user)

    const list = await caller.draft.list()

    expect(list).toEqual([
      { id: short.id, type: 'post', title: '', updatedAt: day(3) },
      { id: older.id, type: 'article', title: 'Older', updatedAt: day(1) },
    ])
  })

  test(`sends at most ${DRAFT_LIST_LIMIT}`, async ({ tx }) => {
    const user = await insertUser(tx)
    // One statement for all the rows.
    await tx.execute(sql`
      INSERT INTO drafts (id, author_id)
      SELECT left(${user.id}, 20) || lpad(i::text, 6, '0'), ${user.id}
      FROM generate_series(1, ${DRAFT_LIST_LIMIT + 1}) AS i`)
    const caller = await callerFor(tx, user)

    expect(await caller.draft.list()).toHaveLength(DRAFT_LIST_LIMIT)
  })
})

describe('signed out', () => {
  test.for(['get', 'list'] as const)('draft.%s answers UNAUTHORIZED', async (name, { tx }) => {
    const caller = await callerFor(tx, null)
    const call = name === 'get' ? caller.draft.get({ id: ulid() }) : caller.draft.list()
    await expect(call).rejects.toMatchObject({ code: 'UNAUTHORIZED' })
  })
})
