import { type DatabaseSession, sql, ulid } from '@hux/datasource'
import {
  type AssetRowInput,
  type DraftRowInput,
  insertAsset,
  insertDraft,
  insertSpace,
  insertUser,
} from '@hux/datasource/testing'

import { onTestFinished } from 'vitest'

import { createTestCaller, testSession } from '../src/testing'

// Rows and callers the publish tests share. Plain functions: each test file brings its own
// database fixture, rollback (`tx`) or commit (`db`).

export type Writer = DatabaseSession

export const t = (text: string, marks: Record<string, boolean> = {}) => ({ text, ...marks })
export const p = (...children: unknown[]) => ({ type: 'p', children })
export const img = (assetId: string) => ({ type: 'img', assetId, children: [t('')] })

export async function callerFor(db: Writer, user: Parameters<typeof testSession>[0]) {
  const { caller, dispose } = await createTestCaller({ db, session: testSession(user) })
  onTestFinished(dispose)
  return caller
}

/** A ready image of `ownerId`'s, uploaded for `draftId`. */
export function readyImage(
  db: Writer,
  ownerId: string,
  draftId: string | null,
  overrides: Partial<AssetRowInput> = {},
) {
  return insertAsset(db, ownerId, {
    status: 'ready',
    key: `i/${ulid()}.png`,
    width: 4,
    height: 3,
    draftId,
    ...overrides,
  })
}

/** An author with a username, a space, and an article draft at revision 1 that publishes. */
export async function articleDraft(db: Writer, overrides: Partial<DraftRowInput> = {}) {
  const user = await insertUser(db)
  const space = await insertSpace(db)
  const draft = await insertDraft(db, user.id, {
    type: 'article',
    title: 'A title',
    subtitle: 'A subtitle',
    spaceId: space.id,
    body: [p(t('Hello, world.'))],
    ...overrides,
  })
  return { user, space, draft }
}

/** An author with a username and a short post draft at revision 1 that publishes. */
export async function shortPostDraft(db: Writer, overrides: Partial<DraftRowInput> = {}) {
  const user = await insertUser(db)
  const draft = await insertDraft(db, user.id, {
    type: 'post',
    body: [p(t('Just this.'))],
    ...overrides,
  })
  return { user, draft }
}

export async function countRows(
  db: Writer,
  table: 'posts' | 'drafts' | 'tags' | 'post_tags',
  where = sql`TRUE`,
) {
  const [row] = await db.execute<{ n: number }>(
    sql`SELECT count(*)::int AS n FROM ${sql.identifier(table)} WHERE ${where}`,
  )
  return row?.n ?? 0
}

/** What a failed call's error says, as the caller sees it: its code, reason and problems. */
export function refusal(error: unknown) {
  const cause = (error as { cause?: { reason?: unknown; problems?: unknown } }).cause
  return {
    code: (error as { code?: unknown }).code,
    reason: cause?.reason,
    problems: cause?.problems,
  }
}

/** Awaits `run` and answers its refusal; fails the test when it succeeds. */
export async function refused(run: Promise<unknown>) {
  const error = await run.then(
    (value: unknown) => {
      throw new Error(`expected a refusal, got ${JSON.stringify(value)}`)
    },
    (reason: unknown) => reason,
  )
  return refusal(error)
}

/** `count` ready images of `ownerId`'s for `draftId`, in one statement; their ids in order. */
export async function readyImages(db: Writer, ownerId: string, draftId: string, count: number) {
  const values = Array.from({ length: count }, () => ({
    id: ulid(),
    ownerId,
    draftId,
    status: 'ready' as const,
    key: `i/${ulid()}.png`,
    width: 4,
    height: 3,
    contentType: 'image/png' as const,
    byteSize: 1,
  }))
  await db.execute(sql`
    INSERT INTO assets (id, owner_id, draft_id, status, key, width, height, content_type, byte_size)
    SELECT * FROM jsonb_to_recordset(${JSON.stringify(values)}::jsonb) AS v(
      id text, "ownerId" text, "draftId" text, status text, key text, width int, height int,
      "contentType" text, "byteSize" int)`)
  return values.map((value) => value.id)
}
