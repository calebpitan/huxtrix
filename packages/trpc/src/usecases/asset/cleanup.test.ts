import { AssetRepository, type DatabaseSession, sql } from '@hux/datasource'
import { insertAsset, insertPost } from '@hux/datasource/testing'
import { getLogger } from '@hux/logger'

import { describe, expect, vi } from 'vitest'

import { authorWithDraft, insertAssetRows } from '../../../test/assets'
import { test } from '../../../test/database'
import { CLEANUP_BATCH } from '../../services/image/limits'
import { createMemoryStorage } from '../../testing/storage'
import { cleanupAssets } from './cleanup'

const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000)
const OLD = hoursAgo(25)
const YOUNG = hoursAgo(23)

async function exists(db: DatabaseSession, id: string) {
  const [row] = await db.execute<{ n: number }>(
    sql`SELECT count(*)::int AS n FROM assets WHERE id = ${id}`,
  )
  return row?.n === 1
}

describe('cleanupAssets', () => {
  test('removes stale and orphaned assets with their objects, and keeps every asset in use', async ({
    tx,
  }) => {
    const { user, draft } = await authorWithDraft(tx)
    const post = await insertPost(tx, user.id)
    const storage = createMemoryStorage()
    const ready = (key: string, overrides: Parameters<typeof insertAsset>[2] = {}) =>
      insertAsset(tx, user.id, { status: 'ready', key, width: 1, height: 1, ...overrides })

    const stalePending = await insertAsset(tx, user.id, { draftId: draft.id, createdAt: OLD })
    const halfDone = await insertAsset(tx, user.id, {
      draftId: draft.id,
      key: 'i/half.png',
      createdAt: OLD,
    })
    const staleRefused = await insertAsset(tx, user.id, {
      status: 'refused',
      refusalReason: 'asset-too-large',
      createdAt: OLD,
    })
    const orphan = await ready('i/orphan.png', { createdAt: OLD })
    const kept = [
      await insertAsset(tx, user.id, { draftId: draft.id, createdAt: YOUNG }),
      await insertAsset(tx, user.id, {
        status: 'refused',
        refusalReason: 'asset-too-large',
        createdAt: YOUNG,
      }),
      await ready('i/young.png', { createdAt: YOUNG }),
      await ready('i/in-draft.png', { draftId: draft.id, createdAt: OLD }),
      await ready('i/in-post.png', { postId: post.id, createdAt: OLD }),
    ]
    storage.seed('uploads', `u/${stalePending.id}`, new Uint8Array(1))
    storage.seed('uploads', `u/${halfDone.id}`, new Uint8Array(1))
    storage.seed('uploads', `u/${staleRefused.id}`, new Uint8Array(1))
    for (const key of ['i/half.png', 'i/orphan.png', 'i/in-draft.png', 'i/in-post.png']) {
      storage.seed('images', key, new Uint8Array(1))
    }

    const result = await cleanupAssets({ assets: new AssetRepository(tx), storage })

    expect(result).toMatchObject({
      removedPending: 2,
      removedRefused: 1,
      removedOrphans: 1,
      failedObjects: 0,
      more: false,
    })
    for (const gone of [stalePending, halfDone, staleRefused, orphan]) {
      expect(await exists(tx, gone.id)).toBe(false)
    }
    for (const asset of kept) expect(await exists(tx, asset.id)).toBe(true)
    expect(storage.keys('uploads')).toEqual([])
    expect(storage.keys('images')).toEqual(['i/in-draft.png', 'i/in-post.png'])
  })

  test("never removes a post's cover, even one publish did not attach", async ({ tx }) => {
    const { user } = await authorWithDraft(tx)
    const storage = createMemoryStorage()
    const ready = (key: string) =>
      insertAsset(tx, user.id, { status: 'ready', key, width: 1, height: 1, createdAt: OLD })
    const cover = await ready('i/cover.png')
    const orphan = await ready('i/orphan.png')
    await insertPost(tx, user.id, { coverAssetId: cover.id })
    storage.seed('images', 'i/cover.png', new Uint8Array(1))
    storage.seed('images', 'i/orphan.png', new Uint8Array(1))

    const result = await cleanupAssets({ assets: new AssetRepository(tx), storage })

    expect(result).toMatchObject({
      removedOrphans: 1,
      failedObjects: 0,
      failedRows: 0,
      more: false,
    })
    expect(await exists(tx, cover.id)).toBe(true)
    expect(await exists(tx, orphan.id)).toBe(false)
    expect(storage.keys('images')).toEqual(['i/cover.png'])
  })

  test('counts and skips a row the database will not delete, and goes on', async ({ tx }) => {
    const { user } = await authorWithDraft(tx)
    const stuck = await insertAsset(tx, user.id, { createdAt: hoursAgo(26) })
    const next = await insertAsset(tx, user.id, { createdAt: OLD })
    const assets = new AssetRepository(tx)
    const refused = Object.assign(new Error('update or delete violates a foreign key'), {
      cause: Object.assign(new Error('fk'), { code: '23503' }),
    })
    vi.spyOn(assets, 'deleteForCleanup').mockImplementation(async (row) => {
      if (row.id === stuck.id) throw refused
      return AssetRepository.prototype.deleteForCleanup.call(assets, row)
    })
    const info = vi.spyOn(getLogger(), 'info')

    const result = await cleanupAssets({ assets, storage: createMemoryStorage() })

    expect(result).toMatchObject({ removedPending: 1, failedRows: 1, more: false })
    expect(await exists(tx, stuck.id)).toBe(true)
    expect(await exists(tx, next.id)).toBe(false)
    const line = info.mock.calls.find(([message]) => message === 'asset cleanup')?.[1]
    expect(line).toMatchObject({ failedRows: 1, row: { type: 'Error', code: '23503' } })
    expect(JSON.stringify(line)).not.toContain('violates')
    info.mockRestore()
  })

  test('removes an image whose draft was deleted and that no post holds', async ({ tx }) => {
    const { user, draft } = await authorWithDraft(tx)
    const asset = await insertAsset(tx, user.id, {
      status: 'ready',
      key: 'i/left.png',
      width: 1,
      height: 1,
      draftId: draft.id,
      createdAt: OLD,
    })
    await tx.execute(sql`DELETE FROM drafts WHERE id = ${draft.id}`)

    const result = await cleanupAssets({
      assets: new AssetRepository(tx),
      storage: createMemoryStorage(),
    })

    expect(result.removedOrphans).toBe(1)
    expect(await exists(tx, asset.id)).toBe(false)
  })

  test('keeps a row whose object delete failed, says how in its line, and the next run finishes', async ({
    tx,
  }) => {
    const { user } = await authorWithDraft(tx)
    const asset = await insertAsset(tx, user.id, { createdAt: OLD })
    const storage = createMemoryStorage()
    storage.failNext('delete')
    const info = vi.spyOn(getLogger(), 'info')

    const first = await cleanupAssets({ assets: new AssetRepository(tx), storage })

    expect(first).toMatchObject({ removedPending: 0, failedObjects: 1, more: false })
    expect(await exists(tx, asset.id)).toBe(true)
    const line = info.mock.calls.find(([message]) => message === 'asset cleanup')?.[1]
    expect(line).toMatchObject({
      failedObjects: 1,
      storage: { operation: 'delete', kind: 'status', status: 503, code: undefined },
    })
    info.mockRestore()

    expect((await cleanupAssets({ assets: new AssetRepository(tx), storage })).removedPending).toBe(
      1,
    )
  })

  test(`goes past one batch of ${CLEANUP_BATCH}, and stops at its budget`, async ({ tx }) => {
    const { user } = await authorWithDraft(tx)
    await insertAssetRows(tx, user.id, CLEANUP_BATCH + 1, { createdAt: OLD })
    const assets = new AssetRepository(tx)
    const storage = createMemoryStorage()

    const none = await cleanupAssets({ assets, storage, budgetMs: 0 })
    expect(none).toMatchObject({ removedPending: 0, more: true })

    const all = await cleanupAssets({ assets, storage })
    expect(all).toMatchObject({ removedPending: CLEANUP_BATCH + 1, more: false })
  })
})
