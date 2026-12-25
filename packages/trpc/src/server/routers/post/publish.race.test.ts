import { type Database, DraftRepository, TagRepository, sql, ulid } from '@hux/datasource'

import { describe, expect, onTestFinished } from 'vitest'

import { test } from '../../../../test/database'
import { articleDraft, callerFor, countRows } from '../../../../test/publish'
import { draftSave } from '../../../testing'

/**
 * Commit mode: the caller runs on the root database, so each call opens its own transaction on
 * its own pooled connection, and calls race for real. What a test writes stays; each makes its own
 * rows from fresh ULIDs, so no other test reads or blocks on them.
 *
 * The retired-id test adds a trigger, which commit mode cannot roll back. It is made inside the
 * test, fires only for that test's draft id, and is dropped when the test ends, whatever its
 * outcome (`onTestFinished`), so it cannot reach another test or file.
 */

const RACE_TIMEOUT = 15_000

async function backendPid(session: Pick<Database, 'execute'>) {
  const [row] = await session.execute<{ pid: number }>(sql`SELECT pg_backend_pid() AS pid`)
  if (!row) throw new Error('no backend pid')
  return row.pid
}

/**
 * Resolves once `count` sessions wait, directly or behind another waiter, on backend `pid`:
 * the second of two calls on one row waits on the first, not on the holder. Polls every 5 ms, up
 * to 1,000 times; another test's lock waits never count, as they wait on no session of this one.
 */
async function untilBlockedByPid(db: Database, pid: number, count = 1) {
  for (let attempt = 0; attempt < 1_000; attempt++) {
    const rows = await db.execute<{ pid: number; blockers: number[] }>(sql`
      SELECT pid, pg_blocking_pids(pid) AS blockers FROM pg_stat_activity
      WHERE cardinality(pg_blocking_pids(pid)) > 0`)
    const behind = new Set([pid])
    for (let grew = true; grew; ) {
      grew = false
      for (const row of rows) {
        if (!behind.has(row.pid) && row.blockers.some((blocker) => behind.has(blocker))) {
          behind.add(row.pid)
          grew = true
        }
      }
    }
    if (behind.size - 1 >= count) return
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error(`fewer than ${count} sessions became blocked by ${pid}`)
}

/** Resolves once `count` sessions are blocked by `holder`, the transaction the test keeps open. */
async function untilBlockedBy(db: Database, holder: Pick<Database, 'execute'>, count = 1) {
  await untilBlockedByPid(db, await backendPid(holder), count)
}

const settle = <T>(promise: Promise<T>) =>
  promise.then(
    (value) => ({ value }),
    (error: unknown) => ({ error }),
  )

describe('post.publish racing', { timeout: RACE_TIMEOUT }, () => {
  test('two publishes of one draft: one post, and both answer it', async ({ db }) => {
    const { user, draft } = await articleDraft(db)
    const caller = await callerFor(db, user)
    let calls: Promise<unknown>[] = []

    // Hold the draft so both calls are in flight at once, then let them go.
    await db.transaction(async (holder) => {
      await new DraftRepository(holder).lockForPublish(draft.id, user.id, 1)
      calls = [1, 2].map(() => caller.post.publish({ draftId: draft.id, revision: 1 }))
      await untilBlockedBy(db, holder, 2)
    })

    const [a, b] = await Promise.all(calls)
    expect(a).toEqual(b)
    expect(a).toMatchObject({ status: 'published' })
    expect(await countRows(db, 'posts', sql`draft_id = ${draft.id}`)).toBe(1)
  })

  test('two authors publishing the same new tags in opposite orders: both publish, one row each', async ({
    db,
  }) => {
    const key = ulid().toLowerCase()
    const [x, y] = [`zx-${key}`, `zy-${key}`]
    const first = await articleDraft(db, { tags: [x, y] })
    const second = await articleDraft(db, { tags: [y, x] })
    const callers = await Promise.all([callerFor(db, first.user), callerFor(db, second.user)])
    let calls: Promise<unknown>[] = []

    // Hold the first tag in slug order, so both publishes wait on it with neither holding the other.
    await db.transaction(async (holder) => {
      await new TagRepository(holder).ensure([x])
      calls = [
        callers[0].post.publish({ draftId: first.draft.id, revision: 1 }),
        callers[1].post.publish({ draftId: second.draft.id, revision: 1 }),
      ]
      await untilBlockedBy(db, holder, 2)
    })

    const answers = await Promise.all(calls.map(settle))
    expect(answers).toEqual([
      { value: expect.objectContaining({ status: 'published' }) as unknown },
      { value: expect.objectContaining({ status: 'published' }) as unknown },
    ])
    expect(await countRows(db, 'tags', sql`slug IN (${x}, ${y})`)).toBe(2)
  })

  test('a first save that waits on the draft publish just deleted answers draft-published, and leaves no row', async ({
    db,
  }) => {
    const { user, draft } = await articleDraft(db)
    const caller = await callerFor(db, user)
    // A key no other test holds: advisory locks are shared by the whole database.
    const lock = 1 + Math.floor(Math.random() * 2_000_000_000)
    const name = `test_publish_pause_${draft.id.toLowerCase()}`

    // Pauses publish right after it deletes this draft, until the test lets go of the lock.
    await db.execute(
      sql.raw(`
        CREATE FUNCTION ${name}() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN PERFORM pg_advisory_xact_lock(${lock}); RETURN OLD; END $$;
        CREATE TRIGGER ${name} AFTER DELETE ON drafts FOR EACH ROW
          WHEN (OLD.id = '${draft.id}') EXECUTE FUNCTION ${name}();`),
    )
    onTestFinished(async () => {
      await db.execute(
        sql.raw(`DROP TRIGGER IF EXISTS ${name} ON drafts; DROP FUNCTION IF EXISTS ${name}();`),
      )
    })

    let publishing: Promise<unknown> | undefined
    let saving: Promise<unknown> | undefined
    await db.transaction(async (holder) => {
      await holder.execute(sql`SELECT pg_advisory_xact_lock(${lock})`)
      publishing = settle(caller.post.publish({ draftId: draft.id, revision: 1 }))
      await untilBlockedBy(db, holder)
      // A first save from a tab that never had the draft: its insert waits on the deleted row.
      saving = settle(caller.draft.save(draftSave(draft.id, { changes: { title: 'late' } })))
      const publisher = await db.execute<{ pid: number }>(sql`
        SELECT pid FROM pg_stat_activity
        WHERE ${await backendPid(holder)}::int = ANY(pg_blocking_pids(pid))`)
      expect(publisher).toHaveLength(1)
      // The save is held by publish's lock on the deleted row: the window the test is about.
      await untilBlockedByPid(db, publisher[0]!.pid)
    })

    expect(await publishing).toMatchObject({ value: { status: 'published' } })
    expect(await saving).toMatchObject({
      error: { code: 'NOT_FOUND', cause: { reason: 'draft-published' } },
    })
    expect(await countRows(db, 'drafts', sql`id = ${draft.id}`)).toBe(0)
  })
})
