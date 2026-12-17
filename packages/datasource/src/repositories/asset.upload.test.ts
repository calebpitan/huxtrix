import { describe, expect } from 'vitest'

import { test } from '../../test/database'
import { sql } from '../drizzle'
import { ulid } from '../schema'
import { insertAsset, insertDraft, insertPost, insertUser } from '../testing'
import type { DatabaseSession } from '../type'
import { AssetRepository } from './asset'

const HOUR = 3600
const DAY = 24 * HOUR

const hoursAgo = (hours: number) => new Date(Date.now() - hours * HOUR * 1000)

async function setup(tx: DatabaseSession) {
  const owner = await insertUser(tx)
  const draft = await insertDraft(tx, owner.id)
  const ready = (overrides: Parameters<typeof insertAsset>[2] = {}) =>
    insertAsset(tx, owner.id, {
      status: 'ready',
      key: `i/${ulid()}.png`,
      width: 4,
      height: 3,
      draftId: draft.id,
      ...overrides,
    })
  return { owner, draft, ready, repo: new AssetRepository(tx) }
}

const claim = (id: string, ownerId: string) => ({
  id,
  ownerId,
  leaseSeconds: 120,
  maxAgeSeconds: HOUR,
})

describe('AssetRepository: upload', () => {
  test("lockDraftForUpload finds the author's draft only", async ({ tx }) => {
    const { owner, draft, repo } = await setup(tx)
    const other = await insertUser(tx)

    expect(await repo.lockDraftForUpload(draft.id, owner.id)).toBe(true)
    expect(await repo.lockDraftForUpload(draft.id, other.id)).toBe(false)
    expect(await repo.lockDraftForUpload(ulid(), owner.id)).toBe(false)
  })

  test("lockAndCountRecent counts the owner's assets of the window, refused ones included", async ({
    tx,
  }) => {
    const { owner, repo } = await setup(tx)
    const other = await insertUser(tx)
    await insertAsset(tx, owner.id)
    await insertAsset(tx, owner.id, { status: 'refused', refusalReason: 'asset-too-large' })
    await insertAsset(tx, owner.id, { createdAt: hoursAgo(25) })
    await insertAsset(tx, other.id)

    expect(await repo.lockAndCountRecent(owner.id, DAY)).toBe(2)
  })
})

describe('AssetRepository: confirm', () => {
  test('claimForConfirm claims a fresh pending asset of the owner, once', async ({ tx }) => {
    const { owner, repo } = await setup(tx)
    const asset = await insertAsset(tx, owner.id)

    const claimed = await repo.claimForConfirm(claim(asset.id, owner.id))

    expect(claimed?.id).toBe(asset.id)
    expect(claimed?.confirmingUntil?.getTime()).toBeGreaterThan(Date.now() + 100_000)
    // Held until the lease ends
    expect(await repo.claimForConfirm(claim(asset.id, owner.id))).toBeUndefined()
  })

  test('claimForConfirm refuses what it must not claim', async ({ tx }) => {
    const { owner, ready, repo } = await setup(tx)
    const other = await insertUser(tx)
    const pending = await insertAsset(tx, owner.id)
    const old = await insertAsset(tx, owner.id, { createdAt: hoursAgo(1.1) })
    const refused = await insertAsset(tx, owner.id, {
      status: 'refused',
      refusalReason: 'asset-too-large',
    })
    const done = await ready()

    expect(await repo.claimForConfirm(claim(pending.id, other.id))).toBeUndefined()
    expect(await repo.claimForConfirm(claim(old.id, owner.id))).toBeUndefined()
    expect(await repo.claimForConfirm(claim(refused.id, owner.id))).toBeUndefined()
    expect(await repo.claimForConfirm(claim(done.id, owner.id))).toBeUndefined()
  })

  test('claimForConfirm takes over a claim that has expired', async ({ tx }) => {
    const { owner, repo } = await setup(tx)
    const asset = await insertAsset(tx, owner.id, { confirmingUntil: hoursAgo(0.01) })

    expect((await repo.claimForConfirm(claim(asset.id, owner.id)))?.id).toBe(asset.id)
  })

  test('releaseClaim clears only the claim it took', async ({ tx }) => {
    const { owner, repo } = await setup(tx)
    const asset = await insertAsset(tx, owner.id)
    const claimed = await repo.claimForConfirm(claim(asset.id, owner.id))
    const until = claimed?.confirmingUntil
    if (!until) throw new Error('not claimed')

    expect(await repo.releaseClaim(asset.id, new Date(until.getTime() - 1))).toBe(false)
    expect((await repo.findOwned(asset.id, owner.id))?.confirmingUntil).toEqual(until)

    // The `Date` the claim returned matches the stored value exactly.
    expect(await repo.releaseClaim(asset.id, until)).toBe(true)
    expect((await repo.findOwned(asset.id, owner.id))?.confirmingUntil).toBeNull()
  })

  test('recordKey keeps the first key, and records none once the row is not pending', async ({
    tx,
  }) => {
    const { owner, ready, repo } = await setup(tx)
    const asset = await insertAsset(tx, owner.id)
    const done = await ready()

    expect(await repo.recordKey(asset.id, 'i/first.png')).toBe('i/first.png')
    expect(await repo.recordKey(asset.id, 'i/second.png')).toBe('i/first.png')
    expect(await repo.recordKey(done.id, 'i/third.png')).toBeUndefined()
    expect(await repo.recordKey(ulid(), 'i/fourth.png')).toBeUndefined()
  })

  test('markReady writes what the server made, once, and ends the claim', async ({ tx }) => {
    const { owner, repo } = await setup(tx)
    const asset = await insertAsset(tx, owner.id, { contentType: 'image/jpeg', byteSize: 900 })
    await repo.claimForConfirm(claim(asset.id, owner.id))
    const ready = {
      id: asset.id,
      ownerId: owner.id,
      contentType: 'image/png' as const,
      byteSize: 700,
      width: 30,
      height: 20,
      animated: true,
    }

    // No key recorded yet
    expect(await repo.markReady(ready)).toBeUndefined()

    await repo.recordKey(asset.id, 'i/k.png')
    expect(await repo.markReady(ready)).toMatchObject({
      status: 'ready',
      contentType: 'image/png',
      byteSize: 700,
      width: 30,
      height: 20,
      animated: true,
      key: 'i/k.png',
      confirmingUntil: null,
    })
    expect(await repo.markReady(ready)).toBeUndefined()
  })

  test('markReady finds nothing for a deleted row', async ({ tx }) => {
    const { owner, repo } = await setup(tx)
    const asset = await insertAsset(tx, owner.id, { key: 'i/gone.png' })
    await tx.execute(sql`DELETE FROM assets WHERE id = ${asset.id}`)

    expect(
      await repo.markReady({
        id: asset.id,
        ownerId: owner.id,
        contentType: 'image/png',
        byteSize: 1,
        width: 1,
        height: 1,
        animated: false,
      }),
    ).toBeUndefined()
  })

  test('markRefused records the reason on a pending row only', async ({ tx }) => {
    const { owner, ready, repo } = await setup(tx)
    const asset = await insertAsset(tx, owner.id)
    await repo.claimForConfirm(claim(asset.id, owner.id))
    const done = await ready()

    expect(await repo.markRefused(asset.id, 'asset-not-an-image')).toBe(true)
    expect(await repo.findOwned(asset.id, owner.id)).toMatchObject({
      status: 'refused',
      refusalReason: 'asset-not-an-image',
      confirmingUntil: null,
    })
    expect(await repo.markRefused(asset.id, 'asset-too-large')).toBe(false)
    expect(await repo.markRefused(done.id, 'asset-too-large')).toBe(false)
  })
})

describe('AssetRepository.listReadyForDraft', () => {
  test("lists the owner's ready assets of the draft, oldest first, up to the limit", async ({
    tx,
  }) => {
    const { owner, draft, ready, repo } = await setup(tx)
    const other = await insertUser(tx)
    const otherDraft = await insertDraft(tx, owner.id)
    const second = await ready({ createdAt: hoursAgo(1) })
    const first = await ready({ createdAt: hoursAgo(2) })
    const third = await ready({ createdAt: hoursAgo(0.5) })
    await insertAsset(tx, owner.id, { draftId: draft.id })
    await insertAsset(tx, owner.id, {
      draftId: draft.id,
      status: 'refused',
      refusalReason: 'asset-too-large',
    })
    await ready({ draftId: otherDraft.id })

    const ids = async (limit: number) =>
      (await repo.listReadyForDraft(draft.id, owner.id, limit)).map((asset) => asset.id)

    expect(await ids(10)).toEqual([first.id, second.id, third.id])
    expect(await ids(2)).toEqual([first.id, second.id])
    expect(await repo.listReadyForDraft(draft.id, other.id, 10)).toEqual([])
    expect(await repo.listReadyForDraft(ulid(), owner.id, 10)).toEqual([])
  })
})

describe('AssetRepository: cleanup', () => {
  test('listStale lists pending and refused rows past the age, oldest first', async ({ tx }) => {
    const { owner, ready, repo } = await setup(tx)
    const refused = await insertAsset(tx, owner.id, {
      status: 'refused',
      refusalReason: 'asset-too-large',
      createdAt: hoursAgo(30),
    })
    const pending = await insertAsset(tx, owner.id, { key: 'i/half.png', createdAt: hoursAgo(25) })
    await insertAsset(tx, owner.id, { createdAt: hoursAgo(23) })
    await ready({ createdAt: hoursAgo(48) })

    const stale = await repo.listStale(DAY, 100)
    const mine = stale.filter((row) => row.id === refused.id || row.id === pending.id)

    expect(mine).toEqual([
      { id: refused.id, key: null, status: 'refused' },
      { id: pending.id, key: 'i/half.png', status: 'pending' },
    ])
    expect(stale).toHaveLength(2)
    expect(await repo.listStale(DAY, 1)).toHaveLength(1)
  })

  test('listOrphans lists ready rows no draft and no post holds', async ({ tx }) => {
    const { owner, ready, repo } = await setup(tx)
    const post = await insertPost(tx, owner.id)
    const orphan = await ready({ draftId: null, createdAt: hoursAgo(25) })
    await ready({ createdAt: hoursAgo(25) })
    await ready({ draftId: null, postId: post.id, createdAt: hoursAgo(25) })
    await ready({ draftId: null, createdAt: hoursAgo(23) })

    expect(await repo.listOrphans(DAY, 100)).toEqual([
      { id: orphan.id, key: orphan.key, status: 'ready' },
    ])
  })

  test("listOrphans and deleteForCleanup leave alone an asset a post's or a draft's cover points at", async ({
    tx,
  }) => {
    const { owner, ready, repo } = await setup(tx)
    const postCover = await ready({ draftId: null, createdAt: hoursAgo(25) })
    const draftCover = await ready({ draftId: null, createdAt: hoursAgo(25) })
    await insertPost(tx, owner.id, { coverAssetId: postCover.id })
    await insertDraft(tx, owner.id, { coverAssetId: draftCover.id })

    expect(await repo.listOrphans(DAY, 100)).toEqual([])
    for (const cover of [postCover, draftCover]) {
      expect(await repo.deleteForCleanup({ id: cover.id, key: cover.key, status: 'ready' })).toBe(
        false,
      )
    }
  })

  test('deleteForCleanup deletes only a row still as it was listed', async ({ tx }) => {
    const { owner, draft, ready, repo } = await setup(tx)
    const pending = await insertAsset(tx, owner.id)
    const nowReady = await ready()
    const orphan = await ready({ draftId: null })
    const reattached = await ready()

    expect(await repo.deleteForCleanup({ id: pending.id, key: null, status: 'pending' })).toBe(true)
    // Listed as pending, then a confirm made it ready
    expect(
      await repo.deleteForCleanup({ id: nowReady.id, key: nowReady.key, status: 'pending' }),
    ).toBe(false)
    expect(await repo.deleteForCleanup({ id: orphan.id, key: orphan.key, status: 'ready' })).toBe(
      true,
    )
    // Listed as an orphan, but a draft holds it
    expect(
      await repo.deleteForCleanup({ id: reattached.id, key: reattached.key, status: 'ready' }),
    ).toBe(false)
    expect((await repo.findOwned(reattached.id, owner.id))?.draftId).toBe(draft.id)
  })
})
