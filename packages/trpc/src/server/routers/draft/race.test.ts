import {
  AssetRepository,
  type Database,
  DraftRepository,
  PostRepository,
  sql,
  ulid,
} from '@hux/datasource'
import { insertAsset, insertDraft, insertPost, insertUser } from '@hux/datasource/testing'

import { describe, expect, onTestFinished } from 'vitest'

import { test } from '../../../../test/database'
import { createTestCaller, draftSave, testSession } from '../../../testing'

/**
 * Commit mode: the caller runs on the root database, so each save opens its own transaction on its
 * own pooled connection, and two of them race for real. A test holds one transaction open, starts
 * the other, and polls `pg_stat_activity` until it waits on a lock. No sleeps.
 */

/** Two connections and a polled lock wait: slower than a rollback test under a full parallel run. */
const RACE_TIMEOUT = 15_000

async function untilAnotherSessionWaits(db: Database) {
  for (let attempt = 0; attempt < 5_000; attempt++) {
    const [row] = await db.execute<{ waiting: number }>(sql`
      SELECT count(*)::int AS waiting FROM pg_stat_activity
      WHERE datname = current_database() AND wait_event_type = 'Lock'`)
    if ((row?.waiting ?? 0) > 0) return
  }
  throw new Error('no session started waiting on a lock')
}

async function callerOf(db: Database, user: Parameters<typeof testSession>[0]) {
  const { caller, dispose } = await createTestCaller({ db, session: testSession(user) })
  onTestFinished(dispose)
  return caller
}

describe('draft.save racing', { timeout: RACE_TIMEOUT }, () => {
  test('a save that changes the cover while publish holds the draft waits, then answers draft-published', async ({
    db,
  }) => {
    const user = await insertUser(db)
    const draft = await insertDraft(db, user.id)
    const ready = () =>
      insertAsset(db, user.id, {
        status: 'ready',
        key: `i/${ulid()}.png`,
        width: 4,
        height: 3,
        draftId: draft.id,
      })
    // The save sets the very image publish attaches, so a save that locked its images before the
    // draft row would deadlock with publish.
    const cover = await ready()
    const caller = await callerOf(db, user)
    let saving: Promise<unknown> | undefined

    // #68's publish sequence, by hand: the draft row first, then its assets.
    await db.transaction(async (publish) => {
      expect(await new DraftRepository(publish).lockForPublish(draft.id, user.id, 1)).toBeDefined()
      saving = caller.draft
        .save(draftSave(draft.id, { baseRevision: 1, changes: { coverAssetId: cover.id } }))
        .then(
          (value) => ({ value }),
          (error: unknown) => ({ error }),
        )
      await untilAnotherSessionWaits(db)
      const post = await insertPost(publish, user.id, { draftId: draft.id, coverAssetId: cover.id })
      expect(
        await new AssetRepository(publish).attachToPost({
          postId: post.id,
          ownerId: user.id,
          draftId: draft.id,
          assetIds: [cover.id],
        }),
      ).toEqual([cover.id])
      expect(await new DraftRepository(publish).deleteOwned(draft.id, user.id)).toBe(true)
    })

    expect(await saving).toMatchObject({
      error: { code: 'NOT_FOUND', cause: { reason: 'draft-published' } },
    })
    expect(await new PostRepository(db).findByDraftId(user.id, draft.id)).toBeDefined()
    expect(await new DraftRepository(db).findOwned(draft.id, user.id)).toBeUndefined()
  })

  test('two saves on one base: one saved, one conflict carrying the saved copy', async ({ db }) => {
    const user = await insertUser(db)
    const draft = await insertDraft(db, user.id)
    const caller = await callerOf(db, user)

    const results = await Promise.all(
      ['A', 'B'].map((title) =>
        caller.draft.save(draftSave(draft.id, { baseRevision: 1, changes: { title } })),
      ),
    )

    const saved = results.filter((result) => result.status === 'saved')
    const conflicts = results.filter((result) => result.status === 'conflict')
    expect(saved).toHaveLength(1)
    expect(conflicts).toHaveLength(1)
    const stored = await new DraftRepository(db).findOwned(draft.id, user.id)
    expect(stored?.revision).toBe(2)
    expect(conflicts[0]).toMatchObject({ draft: { revision: 2, title: stored?.title } })
  })

  test('the same save sent twice at once: two equal answers, one revision step', async ({ db }) => {
    const user = await insertUser(db)
    const draft = await insertDraft(db, user.id)
    const caller = await callerOf(db, user)
    const input = draftSave(draft.id, { baseRevision: 1, changes: { title: 'Once' } })

    const [first, second] = await Promise.all([caller.draft.save(input), caller.draft.save(input)])

    expect(first).toEqual(second)
    expect((await new DraftRepository(db).findOwned(draft.id, user.id))?.revision).toBe(2)
  })
})
