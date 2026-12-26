import { AssetRepository, type DatabaseSession, sql } from '@hux/datasource'
import { insertDraft, insertUser } from '@hux/datasource/testing'

import { describe, expect, vi } from 'vitest'

import {
  RACE_TIMEOUT,
  assetCaller,
  authorWithDraft,
  insertAssetRows,
  reasonOf,
  untilAnotherSessionWaits,
} from '../../../test/assets'
import { test } from '../../../test/database'
import {
  MAX_UPLOAD_BYTES,
  UPLOADS_PER_DAY,
  UPLOAD_URL_TTL_SECONDS,
} from '../../services/image/limits'
import { unconfiguredStorage } from '../../services/storage/unconfigured'
import { createMemoryStorage } from '../../testing'

async function assetCount(db: DatabaseSession, ownerId: string) {
  const [row] = await db.execute<{ n: number }>(
    sql`SELECT count(*)::int AS n FROM assets WHERE owner_id = ${ownerId}`,
  )
  return row?.n ?? 0
}

const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000)

describe('asset.createUpload', () => {
  test('signs a PUT bound to the type, the size, and five minutes, for a pending row', async ({
    tx,
  }) => {
    const { user, draft, session } = await authorWithDraft(tx)
    const storage = createMemoryStorage()
    const caller = await assetCaller(tx, session, storage)
    const before = Date.now()

    const created = await caller.asset.createUpload({
      draftId: draft.id,
      contentType: 'image/png',
      byteSize: 3,
    })

    expect(created.headers).toEqual({ 'content-type': 'image/png' })
    const ttl = UPLOAD_URL_TTL_SECONDS * 1000
    expect(created.expiresAt.getTime()).toBeGreaterThanOrEqual(before + ttl)
    expect(created.expiresAt.getTime()).toBeLessThanOrEqual(Date.now() + ttl)
    expect(created.expiresInSeconds).toBe(UPLOAD_URL_TTL_SECONDS)
    expect(await new AssetRepository(tx).findOwned(created.id, user.id)).toMatchObject({
      status: 'pending',
      key: null,
      draftId: draft.id,
      contentType: 'image/png',
      byteSize: 3,
    })

    expect(storage.putSigned(created.uploadUrl, new Uint8Array(3), 'image/jpeg')).toBe(403)
    expect(storage.putSigned(created.uploadUrl, new Uint8Array(4), 'image/png')).toBe(403)
    expect(storage.putSigned(created.uploadUrl, new Uint8Array(3), 'image/png')).toBe(200)
    expect(storage.keys('uploads')).toEqual([`u/${created.id}`])
  })

  test('signed out, is refused', async ({ tx }) => {
    const { draft } = await authorWithDraft(tx)
    const caller = await assetCaller(tx, null)

    await expect(
      caller.asset.createUpload({ draftId: draft.id, contentType: 'image/png', byteSize: 1 }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' })
  })

  test.for([
    ['image/svg+xml', 10, 'asset-type-not-allowed'],
    ['text/html', 10, 'asset-type-not-allowed'],
    ['image/heic', 10, 'asset-type-not-allowed'],
    ['image/png', MAX_UPLOAD_BYTES + 1, 'asset-too-large'],
  ] as const)(
    'refuses %s of %i bytes before any URL is signed',
    async ([contentType, byteSize, reason], { tx }) => {
      const { user, draft, session } = await authorWithDraft(tx)
      const storage = createMemoryStorage()
      const sign = vi.spyOn(storage, 'signUpload')
      const caller = await assetCaller(tx, session, storage)

      expect(
        await reasonOf(caller.asset.createUpload({ draftId: draft.id, contentType, byteSize })),
      ).toBe(reason)
      expect(sign).not.toHaveBeenCalled()
      expect(await assetCount(tx, user.id)).toBe(0)
    },
  )

  test("refuses another author's draft and a draft with no row alike", async ({ tx }) => {
    const { user, session } = await authorWithDraft(tx)
    const other = await insertUser(tx)
    const theirs = await insertDraft(tx, other.id)
    const caller = await assetCaller(tx, session)
    const input = { contentType: 'image/png', byteSize: 1 }

    expect(await reasonOf(caller.asset.createUpload({ ...input, draftId: theirs.id }))).toBe(
      'draft-not-found',
    )
    expect(
      await reasonOf(
        caller.asset.createUpload({ ...input, draftId: '01JZZZZZZZZZZZZZZZZZZZZZZZ' }),
      ),
    ).toBe('draft-not-found')
    expect(await assetCount(tx, user.id)).toBe(0)
  })

  test('answers storage-unavailable when the app has no storage', async ({ tx }) => {
    const { draft, session } = await authorWithDraft(tx)
    const caller = await assetCaller(tx, session, unconfiguredStorage)

    const call = caller.asset.createUpload({
      draftId: draft.id,
      contentType: 'image/png',
      byteSize: 1,
    })
    await expect(call).rejects.toMatchObject({ code: 'SERVICE_UNAVAILABLE' })
    expect(await reasonOf(call)).toBe('storage-unavailable')
  })
})

describe('asset.createUpload: the daily limit', () => {
  const input = (draftId: string) => ({ draftId, contentType: 'image/png', byteSize: 1 })

  test('refuses the 201st upload of 24 hours, counting refused ones', async ({ tx }) => {
    const { user, draft, session } = await authorWithDraft(tx)
    await insertAssetRows(tx, user.id, UPLOADS_PER_DAY - 10)
    await insertAssetRows(tx, user.id, 9, { status: 'refused', refusalReason: 'asset-too-large' })
    const caller = await assetCaller(tx, session)

    expect(await reasonOf(caller.asset.createUpload(input(draft.id)))).toBe('resolved')
    expect(await reasonOf(caller.asset.createUpload(input(draft.id)))).toBe('upload-limit-reached')
    expect(await assetCount(tx, user.id)).toBe(UPLOADS_PER_DAY)
  })

  test('does not count an upload older than 24 hours, nor another author’s', async ({ tx }) => {
    const { user, draft, session } = await authorWithDraft(tx)
    const other = await insertUser(tx)
    await insertAssetRows(tx, user.id, UPLOADS_PER_DAY - 1)
    await insertAssetRows(tx, user.id, 1, { createdAt: hoursAgo(25) })
    await insertAssetRows(tx, other.id, 1)
    const caller = await assetCaller(tx, session)

    expect(await reasonOf(caller.asset.createUpload(input(draft.id)))).toBe('resolved')
  })

  test(
    'two calls at 199 at once: exactly one passes',
    { timeout: RACE_TIMEOUT },
    async ({ db }) => {
      const { user, draft, session } = await authorWithDraft(db)
      await insertAssetRows(db, user.id, UPLOADS_PER_DAY - 1)
      const caller = await assetCaller(db, session)

      const outcomes = await Promise.all([
        reasonOf(caller.asset.createUpload(input(draft.id))),
        reasonOf(caller.asset.createUpload(input(draft.id))),
      ])

      expect(outcomes.sort()).toEqual(['resolved', 'upload-limit-reached'])
      expect(await assetCount(db, user.id)).toBe(UPLOADS_PER_DAY)
    },
  )

  test(
    "a second count waits for the first upload's commit, and sees its row",
    { timeout: RACE_TIMEOUT },
    async ({ db }) => {
      const { user, draft } = await authorWithDraft(db)
      await insertAssetRows(db, user.id, UPLOADS_PER_DAY - 1)
      let second: Promise<number> | undefined

      await db.transaction(async (first) => {
        expect(await new AssetRepository(first).lockAndCountRecent(user.id, 86_400)).toBe(199)
        second = db.transaction((other) =>
          new AssetRepository(other).lockAndCountRecent(user.id, 86_400),
        )
        await untilAnotherSessionWaits(db)
        await new AssetRepository(first).create({
          ownerId: user.id,
          draftId: draft.id,
          contentType: 'image/png',
          byteSize: 1,
        })
      })

      expect(await second).toBe(UPLOADS_PER_DAY)
    },
  )
})

describe('asset.createUpload: a draft deleted at the same time', { timeout: RACE_TIMEOUT }, () => {
  test('deleted first: the upload waits for the delete, then answers draft-not-found', async ({
    db,
  }) => {
    const { user, draft, session } = await authorWithDraft(db)
    const caller = await assetCaller(db, session)
    let outcome: Promise<string | null> | undefined

    await db.transaction(async (deleting) => {
      await deleting.execute(sql`DELETE FROM drafts WHERE id = ${draft.id}`)
      outcome = reasonOf(
        caller.asset.createUpload({ draftId: draft.id, contentType: 'image/png', byteSize: 1 }),
      )
      await untilAnotherSessionWaits(db)
    })

    expect(await outcome).toBe('draft-not-found')
    expect(await assetCount(db, user.id)).toBe(0)
  })

  test('checked first: the delete waits for the upload, then leaves the asset with no draft', async ({
    db,
  }) => {
    const { user, draft } = await authorWithDraft(db)
    let deleted: Promise<unknown> | undefined

    const asset = await db.transaction(async (uploading) => {
      const assets = new AssetRepository(uploading)
      expect(await assets.lockDraftForUpload(draft.id, user.id)).toBe(true)
      // A drizzle query runs when it is awaited or chained, so chain it to start it now.
      deleted = db.execute(sql`DELETE FROM drafts WHERE id = ${draft.id}`).then(() => undefined)
      await untilAnotherSessionWaits(db)
      return assets.create({
        ownerId: user.id,
        draftId: draft.id,
        contentType: 'image/png',
        byteSize: 1,
      })
    })
    await deleted

    expect((await new AssetRepository(db).findOwned(asset.id, user.id))?.draftId).toBeNull()
  })
})
