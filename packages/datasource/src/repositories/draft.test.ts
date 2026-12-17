import { describe, expect } from 'vitest'

import { test } from '../../test/database'
import { sql } from '../drizzle'
import { ulid } from '../schema'
import { insertDraft, insertPost, insertUser } from '../testing'
import type { DatabaseSession } from '../type'
import { DRAFT_LIST_LIMIT, DraftRepository, type DraftSaveInput } from './draft'

const saveOf = (input: Partial<DraftSaveInput> & Pick<DraftSaveInput, 'id' | 'authorId'>) => ({
  baseRevision: 0,
  saveId: ulid(),
  changes: {},
  ...input,
})

async function draftRowCount(tx: DatabaseSession, id: string) {
  const [row] = await tx.execute<{ n: number }>(
    sql`SELECT count(*)::int AS n FROM drafts WHERE id = ${id}`,
  )
  return row?.n
}

describe('DraftRepository.save', () => {
  test('a: a first save creates the draft at revision 1 with its fields and save id', async ({
    tx,
  }) => {
    const user = await insertUser(tx)
    const id = ulid()

    const outcome = await new DraftRepository(tx).save(
      saveOf({ id, authorId: user.id, saveId: 's1', changes: { title: 'Hello', type: 'post' } }),
    )

    expect(outcome).toMatchObject({
      kind: 'applied',
      draft: { id, revision: 1, lastSaveId: 's1', title: 'Hello', type: 'post', subtitle: '' },
    })
  })

  test('b: a save on the current revision writes the changes, keeps the rest, raises the revision', async ({
    tx,
  }) => {
    const user = await insertUser(tx)
    const body = [{ type: 'p', children: [{ text: 'kept' }] }]
    const draft = await insertDraft(tx, user.id, {
      title: 'Old',
      subtitle: 'Sub',
      body,
      updatedAt: new Date('2026-01-01T00:00:00Z'),
    })

    const outcome = await new DraftRepository(tx).save(
      saveOf({
        id: draft.id,
        authorId: user.id,
        baseRevision: 1,
        saveId: 's2',
        changes: { title: 'New' },
      }),
    )

    expect(outcome.kind).toBe('applied')
    if (outcome.kind !== 'applied') return
    expect(outcome.draft).toMatchObject({
      revision: 2,
      lastSaveId: 's2',
      title: 'New',
      subtitle: 'Sub',
      body,
    })
    expect(outcome.draft.updatedAt.getTime()).toBeGreaterThan(draft.updatedAt.getTime())
  })

  test('c: a stale base changes nothing and returns the stored copy', async ({ tx }) => {
    const user = await insertUser(tx)
    const draft = await insertDraft(tx, user.id, { revision: 3, title: 'Newer' })

    const outcome = await new DraftRepository(tx).save(
      saveOf({ id: draft.id, authorId: user.id, baseRevision: 2, changes: { title: 'Older' } }),
    )

    expect(outcome).toMatchObject({ kind: 'stale', draft: { revision: 3, title: 'Newer' } })
  })

  test("c': a first save on an id the author already stored is stale", async ({ tx }) => {
    const user = await insertUser(tx)
    const draft = await insertDraft(tx, user.id, { title: 'Other tab', lastSaveId: 'sA' })

    const outcome = await new DraftRepository(tx).save(
      saveOf({ id: draft.id, authorId: user.id, saveId: 'sB', changes: { title: 'This tab' } }),
    )

    expect(outcome).toMatchObject({ kind: 'stale', draft: { title: 'Other tab', revision: 1 } })
  })

  test.for([0, 1])(
    "d: another author's draft is not found and unchanged (base %i)",
    async (baseRevision, { tx }) => {
      const owner = await insertUser(tx)
      const other = await insertUser(tx)
      const draft = await insertDraft(tx, owner.id, { title: 'Mine' })

      const outcome = await new DraftRepository(tx).save(
        saveOf({ id: draft.id, authorId: other.id, baseRevision, changes: { title: 'Theirs' } }),
      )

      expect(outcome).toEqual({ kind: 'not-found' })
      expect(await new DraftRepository(tx).findOwned(draft.id, owner.id)).toMatchObject({
        title: 'Mine',
        revision: 1,
      })
    },
  )

  test('e: the same first save sent twice is applied once', async ({ tx }) => {
    const user = await insertUser(tx)
    const repo = new DraftRepository(tx)
    const input = saveOf({ id: ulid(), authorId: user.id, saveId: 'once', changes: { title: 'T' } })

    expect((await repo.save(input)).kind).toBe('applied')
    expect(await repo.save(input)).toMatchObject({ kind: 'repeated', draft: { revision: 1 } })
  })

  test('e: the same later save sent twice raises the revision once', async ({ tx }) => {
    const user = await insertUser(tx)
    const draft = await insertDraft(tx, user.id)
    const repo = new DraftRepository(tx)
    const input = saveOf({ id: draft.id, authorId: user.id, baseRevision: 1, saveId: 'again' })

    expect((await repo.save(input)).kind).toBe('applied')
    expect(await repo.save(input)).toMatchObject({ kind: 'repeated', draft: { revision: 2 } })
  })

  test('f: a save on a draft deleted elsewhere is not found and does not bring it back', async ({
    tx,
  }) => {
    const user = await insertUser(tx)
    const id = ulid()

    const outcome = await new DraftRepository(tx).save(
      saveOf({ id, authorId: user.id, baseRevision: 3, changes: { title: 'Lost' } }),
    )

    expect(outcome).toEqual({ kind: 'not-found' })
    expect(await draftRowCount(tx, id)).toBe(0)
  })

  test('h: a first save on a published draft id is not found and creates no row', async ({
    tx,
  }) => {
    const user = await insertUser(tx)
    const post = await insertPost(tx, user.id)

    const outcome = await new DraftRepository(tx).save(
      saveOf({ id: post.draftId, authorId: user.id, changes: { title: 'Second tab' } }),
    )

    expect(outcome).toEqual({ kind: 'not-found' })
    expect(await draftRowCount(tx, post.draftId)).toBe(0)
  })

  test('a save that leaves out the body keeps it', async ({ tx }) => {
    const user = await insertUser(tx)
    const body = [{ type: 'blockquote', children: [{ type: 'p', children: [{ text: 'q' }] }] }]
    const draft = await insertDraft(tx, user.id, { body })

    const outcome = await new DraftRepository(tx).save(
      saveOf({ id: draft.id, authorId: user.id, baseRevision: 1, changes: { tags: ['git'] } }),
    )

    expect(outcome).toMatchObject({ kind: 'applied', draft: { body, tags: ['git'] } })
  })

  test('refuses a negative base revision before touching the database', async ({ tx }) => {
    const user = await insertUser(tx)
    await expect(
      new DraftRepository(tx).save(saveOf({ id: ulid(), authorId: user.id, baseRevision: -1 })),
    ).rejects.toThrow(RangeError)
  })
})

describe('DraftRepository reads and deletes', () => {
  test("findOwned, isAuthor, and deleteOwned refuse another author's draft", async ({ tx }) => {
    const owner = await insertUser(tx)
    const other = await insertUser(tx)
    const draft = await insertDraft(tx, owner.id)
    const repo = new DraftRepository(tx)

    expect(await repo.findOwned(draft.id, other.id)).toBeUndefined()
    expect(await repo.isAuthor(draft.id, other.id)).toBe(false)
    expect(await repo.deleteOwned(draft.id, other.id)).toBe(false)
    expect(await repo.isAuthor(draft.id, owner.id)).toBe(true)
    expect(await repo.deleteOwned(draft.id, owner.id)).toBe(true)
    expect(await repo.findOwned(draft.id, owner.id)).toBeUndefined()
  })

  test("listByAuthor lists only the author's drafts, last edited first, without bodies", async ({
    tx,
  }) => {
    const user = await insertUser(tx)
    const other = await insertUser(tx)
    const day = (d: number) => new Date(`2026-12-0${d}T00:00:00Z`)
    // The ids sort the other way round from the edit times: the list must not sort by id.
    const older = await insertDraft(tx, user.id, {
      id: ulid(3000),
      updatedAt: day(1),
      title: 'old',
    })
    const newer = await insertDraft(tx, user.id, {
      id: ulid(1000),
      updatedAt: day(3),
      title: 'new',
    })
    const tie = await insertDraft(tx, user.id, {
      id: ulid(2000),
      updatedAt: day(2),
      createdAt: day(2),
    })
    const tieLater = await insertDraft(tx, user.id, {
      id: ulid(500),
      updatedAt: day(2),
      createdAt: day(3),
    })
    await insertDraft(tx, other.id)

    const list = await new DraftRepository(tx).listByAuthor(user.id)

    expect(list.map((d) => d.id)).toEqual([newer.id, tieLater.id, tie.id, older.id])
    expect(list[0]).toEqual({ id: newer.id, type: 'article', title: 'new', updatedAt: day(3) })
  })

  test(`listByAuthor returns at most the limit asked, and never more than ${DRAFT_LIST_LIMIT}`, async ({
    tx,
  }) => {
    const user = await insertUser(tx)
    for (let i = 0; i < 3; i++) await insertDraft(tx, user.id)
    const repo = new DraftRepository(tx)

    expect(await repo.listByAuthor(user.id, { limit: 2 })).toHaveLength(2)
    expect(await repo.listByAuthor(user.id, { limit: 10_000 })).toHaveLength(3)
  })

  test(`listByAuthor returns ${DRAFT_LIST_LIMIT} of ${DRAFT_LIST_LIMIT + 1} drafts when asked for 1000`, async ({
    tx,
  }) => {
    const user = await insertUser(tx)
    // One statement for all the rows. The ids start with the user's, so they are unique to this test.
    await tx.execute(sql`
      INSERT INTO drafts (id, author_id)
      SELECT left(${user.id}, 20) || lpad(i::text, 6, '0'), ${user.id}
      FROM generate_series(1, ${DRAFT_LIST_LIMIT + 1}) AS i`)

    const list = await new DraftRepository(tx).listByAuthor(user.id, { limit: 1000 })

    expect(list).toHaveLength(DRAFT_LIST_LIMIT)
  })

  test.for([0, -5])('listByAuthor treats a limit of %i as 1', async (limit, { tx }) => {
    const user = await insertUser(tx)
    await insertDraft(tx, user.id)
    await insertDraft(tx, user.id)

    expect(await new DraftRepository(tx).listByAuthor(user.id, { limit })).toHaveLength(1)
  })
})

describe('DraftRepository.save in separate transactions', () => {
  test('each save writes the time of its own transaction to updated_at', async ({ db }) => {
    const user = await insertUser(db)
    const id = ulid()
    const saveIn = (baseRevision: number) =>
      db.transaction((t) =>
        new DraftRepository(t).save({
          id,
          authorId: user.id,
          baseRevision,
          saveId: ulid(),
          changes: {},
        }),
      )

    const first = await saveIn(0)
    const second = await saveIn(1)

    expect(first.kind).toBe('applied')
    expect(second.kind).toBe('applied')
    // Compared in the database, in microseconds: two transactions can start in one millisecond,
    // which a JS Date cannot tell apart. The first save wrote both columns with its own now().
    const [row] = await db.execute<{ later: boolean }>(
      sql`SELECT updated_at > created_at AS later FROM drafts WHERE id = ${id}`,
    )
    expect(row?.later).toBe(true)
  })
})

describe('DraftRepository: counting, and ids in use', () => {
  test("countByAuthor counts only the author's drafts", async ({ tx }) => {
    const user = await insertUser(tx)
    const other = await insertUser(tx)
    await tx.execute(sql`
      INSERT INTO drafts (id, author_id)
      SELECT left(${user.id}, 20) || lpad(i::text, 6, '0'), ${user.id}
      FROM generate_series(1, 3) AS i`)
    await insertDraft(tx, other.id)
    const repo = new DraftRepository(tx)

    expect(await repo.countByAuthor(user.id)).toBe(3)
    expect(await repo.countByAuthor((await insertUser(tx)).id)).toBe(0)
  })

  test('isIdInUse: a free id is not; a draft or post id is, whoever holds it', async ({ tx }) => {
    const user = await insertUser(tx)
    const other = await insertUser(tx)
    const draft = await insertDraft(tx, other.id)
    const published = await insertPost(tx, other.id)
    const deleted = await insertPost(tx, user.id, { deletedAt: new Date() })
    const repo = new DraftRepository(tx)

    expect(await repo.isIdInUse(ulid())).toBe(false)
    expect(await repo.isIdInUse(draft.id)).toBe(true)
    expect(await repo.isIdInUse(published.draftId)).toBe(true)
    expect(await repo.isIdInUse(deleted.draftId)).toBe(true)
    // A post's own id is not a draft id.
    expect(await repo.isIdInUse(published.id)).toBe(false)
  })

  test('listByAuthor breaks a tie on both times by id, highest first', async ({ tx }) => {
    const user = await insertUser(tx)
    const at = '2026-12-01T00:00:00Z'
    // One statement, so every row has the same two times.
    await tx.execute(sql`
      INSERT INTO drafts (id, author_id, created_at, updated_at)
      SELECT left(${user.id}, 20) || lpad(i::text, 6, '0'), ${user.id}, ${at}::timestamptz, ${at}::timestamptz
      FROM unnest(ARRAY[2, 3, 1]) AS i`)

    const list = await new DraftRepository(tx).listByAuthor(user.id)

    expect(list.map((d) => d.id.slice(-1))).toEqual(['3', '2', '1'])
  })
})
