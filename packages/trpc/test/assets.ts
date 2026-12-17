import { AssetModel, type DatabaseSession, sql, ulid } from '@hux/datasource'
import { insertDraft, insertUser } from '@hux/datasource/testing'

import { expect, onTestFinished } from 'vitest'

import { errorReasonOf } from '../src/server/errors/reasons'
import type { Storage } from '../src/services/storage/types'
import {
  type MemoryStorage,
  createMemoryStorage,
  createTestCaller,
  testSession,
} from '../src/testing'

/** A user with one draft, and their session */
export async function authorWithDraft(db: DatabaseSession) {
  const user = await insertUser(db)
  const draft = await insertDraft(db, user.id)
  return { user, draft, session: testSession(user) }
}

/** A caller for `session` on `db`, disposed when the test ends, with a memory store to look into */
export async function assetCaller(
  db: DatabaseSession,
  session: ReturnType<typeof testSession> | null,
  storage: Storage = createMemoryStorage(),
) {
  const { caller, dispose } = await createTestCaller({ db, session, storage })
  onTestFinished(dispose)
  return caller
}

type Caller = Awaited<ReturnType<typeof assetCaller>>

/** `createUpload`, then the browser's PUT of `body` to the signed URL */
export async function upload(
  caller: Caller,
  storage: MemoryStorage,
  draftId: string,
  body: Uint8Array,
  contentType: string,
) {
  const created = await caller.asset.createUpload({
    draftId,
    contentType,
    byteSize: body.byteLength,
  })
  expect(storage.putSigned(created.uploadUrl, body, contentType)).toBe(200)
  return created
}

/** The reason of a failed call, or `'resolved'` when it did not fail */
export async function reasonOf(call: Promise<unknown>): Promise<string | null> {
  try {
    await call
    return 'resolved'
  } catch (error) {
    return errorReasonOf(error)
  }
}

/** Resolves once another session of this database waits on a lock. Polls, never sleeps. */
export async function untilAnotherSessionWaits(db: DatabaseSession) {
  for (let attempt = 0; attempt < 5_000; attempt++) {
    const [row] = await db.execute<{ waiting: number }>(sql`
      SELECT count(*)::int AS waiting FROM pg_stat_activity
      WHERE datname = current_database() AND wait_event_type = 'Lock'`)
    if ((row?.waiting ?? 0) > 0) return
  }
  throw new Error('no session started waiting on a lock')
}

/** Two connections and a polled lock wait; slower than a rollback test when suites run in parallel. */
export const RACE_TIMEOUT = 15_000

/** `count` asset rows of `ownerId` in one statement, pending unless `overrides` say otherwise */
export async function insertAssetRows(
  db: DatabaseSession,
  ownerId: string,
  count: number,
  overrides: Partial<typeof AssetModel.table.$inferInsert> = {},
) {
  if (count === 0) return
  await db.insert(AssetModel.table).values(
    Array.from({ length: count }, () => {
      const id = ulid()
      // A ready row needs a key of its own
      const key = overrides.status === 'ready' ? `i/${id}.png` : undefined
      return { id, ownerId, contentType: 'image/png' as const, byteSize: 1, key, ...overrides }
    }),
  )
}
