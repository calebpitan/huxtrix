import { describe, expect } from 'vitest'

import { test } from '../../test/database'
import { sql } from '../drizzle'
import { ulid } from '../schema'
import { insertDraft, insertPost, insertUser } from '../testing'
import type { Database, DatabaseSession } from '../type'
import { DraftRepository, type DraftSaveInput, type DraftSaveOutcome } from './draft'

/**
 * Commit mode: each `db.transaction` runs on its own pooled connection, so two of them race for
 * real. A test holds the first transaction open, starts the second, waits until Postgres shows it
 * blocked by the first (`pg_blocking_pids`), then lets the first finish.
 *
 * About 150 ms each when the machine is quiet. They hold a second connection and poll for its lock
 * wait, so under a full parallel run they take longer: {@link RACE_TIMEOUT} gives them room.
 */

/** Two connections and a polled lock wait; slower than a rollback test when suites run in parallel. */
const RACE_TIMEOUT = 15_000

/** The backend process of `session`'s connection, to tell who blocks whom. */
async function backendPid(session: Pick<Database, 'execute'>) {
  const [row] = await session.execute<{ pid: number }>(sql`SELECT pg_backend_pid() AS pid`)
  if (!row) throw new Error('no backend pid')
  return row.pid
}

/**
 * Resolves once a session is blocked by `holder`, the transaction the test keeps open. Checks
 * every 5 ms, up to 1,000 times, well inside the test's timeout; another test's lock waits in the
 * same database never count.
 */
async function untilBlockedBy(db: Database, holder: Pick<Database, 'execute'>) {
  const pid = await backendPid(holder)
  for (let attempt = 0; attempt < 1_000; attempt++) {
    const [row] = await db.execute<{ blocked: number }>(sql`
      SELECT count(*)::int AS blocked FROM pg_stat_activity
      WHERE ${pid}::int = ANY(pg_blocking_pids(pid))`)
    if ((row?.blocked ?? 0) > 0) return
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error(`no session became blocked by ${pid}`)
}

const save = (input: DraftSaveInput) => (session: DatabaseSession) =>
  new DraftRepository(session).save(input)

async function draftExists(db: Database, id: string) {
  const [row] = await db.execute<{ n: number }>(
    sql`SELECT count(*)::int AS n FROM drafts WHERE id = ${id}`,
  )
  return row?.n === 1
}

describe('DraftRepository: concurrent saves', { timeout: RACE_TIMEOUT }, () => {
  test('g: two saves on one base revision: exactly one applies, the other is stale', async ({
    db,
  }) => {
    const user = await insertUser(db)
    const draft = await insertDraft(db, user.id)
    let second: Promise<DraftSaveOutcome> | undefined

    const first = await db.transaction(async (a) => {
      const outcome = await save({
        id: draft.id,
        authorId: user.id,
        baseRevision: 1,
        saveId: 'A',
        changes: { title: 'A' },
      })(a)
      second = db.transaction((b) =>
        save({
          id: draft.id,
          authorId: user.id,
          baseRevision: 1,
          saveId: 'B',
          changes: { title: 'B' },
        })(b),
      )
      await untilBlockedBy(db, a)
      return outcome
    })

    expect(first.kind).toBe('applied')
    expect(await second).toMatchObject({ kind: 'stale', draft: { revision: 2, title: 'A' } })
  })

  test('g: two first saves of one new draft: exactly one creates it', async ({ db }) => {
    const user = await insertUser(db)
    const id = ulid()
    let second: Promise<DraftSaveOutcome> | undefined

    const first = await db.transaction(async (a) => {
      const outcome = await save({
        id,
        authorId: user.id,
        baseRevision: 0,
        saveId: 'A',
        changes: {},
      })(a)
      second = db.transaction((b) =>
        save({ id, authorId: user.id, baseRevision: 0, saveId: 'B', changes: {} })(b),
      )
      await untilBlockedBy(db, a)
      return outcome
    })

    expect(first.kind).toBe('applied')
    expect(await second).toMatchObject({ kind: 'stale', draft: { revision: 1, lastSaveId: 'A' } })
  })
})

describe('DraftRepository: a save racing a publish', { timeout: RACE_TIMEOUT }, () => {
  test('a save that waits on a publish finds no draft', async ({ db }) => {
    const user = await insertUser(db)
    const draft = await insertDraft(db, user.id)
    let racing: Promise<DraftSaveOutcome> | undefined

    await db.transaction(async (publish) => {
      const drafts = new DraftRepository(publish)
      expect(await drafts.lockForPublish(draft.id, user.id, 1)).toBeDefined()
      racing = db.transaction((b) =>
        save({ id: draft.id, authorId: user.id, baseRevision: 1, saveId: 'late', changes: {} })(b),
      )
      await untilBlockedBy(db, publish)
      await insertPost(publish, user.id, { draftId: draft.id })
      expect(await drafts.deleteOwned(draft.id, user.id)).toBe(true)
    })

    expect(await racing).toEqual({ kind: 'not-found' })
    expect(await draftExists(db, draft.id)).toBe(false)
  })

  test('lockForPublish gives another author nothing, and leaves the row unlocked', async ({
    db,
  }) => {
    const owner = await insertUser(db)
    const other = await insertUser(db)
    const draft = await insertDraft(db, owner.id)

    await db.transaction(async (publish) => {
      expect(
        await new DraftRepository(publish).lockForPublish(draft.id, other.id, 1),
      ).toBeUndefined()

      // While that transaction is open, another connection can still take the row's lock.
      const locked = await db.transaction((b) =>
        b.execute(sql`SELECT id FROM drafts WHERE id = ${draft.id} FOR UPDATE NOWAIT`),
      )
      expect(locked).toHaveLength(1)
    })
  })

  test('a save that lands first makes the publish stale', async ({ db }) => {
    const user = await insertUser(db)
    const draft = await insertDraft(db, user.id)
    let locked: Promise<unknown> | undefined

    await db.transaction(async (a) => {
      const outcome = await save({
        id: draft.id,
        authorId: user.id,
        baseRevision: 1,
        saveId: 'first',
        changes: {},
      })(a)
      expect(outcome.kind).toBe('applied')
      locked = db.transaction((publish) =>
        new DraftRepository(publish).lockForPublish(draft.id, user.id, 1),
      )
      await untilBlockedBy(db, a)
    })

    expect(await locked).toBeUndefined()
  })

  test('h: a first save that waits on a publish creates no draft', async ({ db }) => {
    const user = await insertUser(db)
    const draft = await insertDraft(db, user.id)
    let racing: Promise<DraftSaveOutcome> | undefined

    await db.transaction(async (publish) => {
      const drafts = new DraftRepository(publish)
      expect(await drafts.lockForPublish(draft.id, user.id, 1)).toBeDefined()
      await insertPost(publish, user.id, { draftId: draft.id })
      expect(await drafts.deleteOwned(draft.id, user.id)).toBe(true)
      // A second tab that never saw the stored draft sends a first save on the same id.
      racing = db.transaction((b) =>
        save({ id: draft.id, authorId: user.id, baseRevision: 0, saveId: 'tab-b', changes: {} })(b),
      )
      await untilBlockedBy(db, publish)
    })

    expect(await racing).toEqual({ kind: 'not-found' })
    expect(await draftExists(db, draft.id)).toBe(false)
  })
})
