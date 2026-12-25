import { insertAsset, insertDraft, insertUser } from '@hux/datasource/testing'

import { describe, expect } from 'vitest'

import { assetCaller, authorWithDraft, insertAssetRows, reasonOf } from '../../../test/assets'
import { test } from '../../../test/database'
import { LIST_FOR_DRAFT_LIMIT } from '../../services/image/limits'
import { unconfiguredStorage } from '../../services/storage/unconfigured'
import { testSession } from '../../testing/session'

const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000)

describe('asset.listForDraft', () => {
  test("lists the author's ready images of the draft, oldest first, in the public shape", async ({
    tx,
  }) => {
    const { user, draft, session } = await authorWithDraft(tx)
    const otherDraft = await insertDraft(tx, user.id)
    const ready = (createdAt: Date, key: string) =>
      insertAsset(tx, user.id, {
        draftId: draft.id,
        status: 'ready',
        key,
        width: 8,
        height: 6,
        contentType: 'image/webp',
        byteSize: 99,
        createdAt,
      })
    const newer = await ready(hoursAgo(1), 'i/newer.webp')
    const older = await ready(hoursAgo(2), 'i/older.webp')
    await insertAsset(tx, user.id, { draftId: draft.id })
    await insertAsset(tx, user.id, {
      draftId: draft.id,
      status: 'refused',
      refusalReason: 'asset-too-large',
    })
    await insertAsset(tx, user.id, {
      draftId: otherDraft.id,
      status: 'ready',
      key: 'i/elsewhere.png',
      width: 1,
      height: 1,
    })
    const caller = await assetCaller(tx, session)

    const listed = await caller.asset.listForDraft({ draftId: draft.id })
    expect(listed.complete).toBe(true)
    expect(listed.images).toEqual([
      {
        id: older.id,
        url: 'https://images.test/i/older.webp',
        contentType: 'image/webp',
        byteSize: 99,
        width: 8,
        height: 6,
        animated: false,
      },
      expect.objectContaining({ id: newer.id, url: 'https://images.test/i/newer.webp' }),
    ])
  })

  test("gives the same empty list for another author's draft and for no draft", async ({ tx }) => {
    const { user, draft } = await authorWithDraft(tx)
    await insertAsset(tx, user.id, {
      draftId: draft.id,
      status: 'ready',
      key: 'i/theirs.png',
      width: 1,
      height: 1,
    })
    const other = await insertUser(tx)
    const caller = await assetCaller(tx, testSession(other))

    const empty = { images: [], complete: true }
    expect(await caller.asset.listForDraft({ draftId: draft.id })).toEqual(empty)
    expect(await caller.asset.listForDraft({ draftId: '01JZZZZZZZZZZZZZZZZZZZZZZZ' })).toEqual(
      empty,
    )
  })

  test(`returns at most ${LIST_FOR_DRAFT_LIMIT}, the oldest, and says the list was cut`, async ({
    tx,
  }) => {
    const { user, draft, session } = await authorWithDraft(tx)
    const newest = await insertAsset(tx, user.id, {
      draftId: draft.id,
      status: 'ready',
      key: 'i/newest.png',
      width: 1,
      height: 1,
    })
    await insertAssetRows(tx, user.id, LIST_FOR_DRAFT_LIMIT, {
      draftId: draft.id,
      status: 'ready',
      width: 1,
      height: 1,
      createdAt: hoursAgo(1),
    })
    const caller = await assetCaller(tx, session)

    const listed = await caller.asset.listForDraft({ draftId: draft.id })

    expect(listed.images).toHaveLength(LIST_FOR_DRAFT_LIMIT)
    expect(listed.images.map((asset) => asset.id)).not.toContain(newest.id)
    expect(listed.complete).toBe(false)
  })

  test(`exactly ${LIST_FOR_DRAFT_LIMIT} images is a complete list`, async ({ tx }) => {
    const { user, draft, session } = await authorWithDraft(tx)
    await insertAssetRows(tx, user.id, LIST_FOR_DRAFT_LIMIT, {
      draftId: draft.id,
      status: 'ready',
      width: 1,
      height: 1,
      createdAt: hoursAgo(1),
    })
    const caller = await assetCaller(tx, session)

    const listed = await caller.asset.listForDraft({ draftId: draft.id })

    expect(listed.images).toHaveLength(LIST_FOR_DRAFT_LIMIT)
    expect(listed.complete).toBe(true)
  })

  test('is refused signed out, and without storage', async ({ tx }) => {
    const { draft, session } = await authorWithDraft(tx)

    const signedOut = await assetCaller(tx, null)
    await expect(signedOut.asset.listForDraft({ draftId: draft.id })).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    })

    const noStorage = await assetCaller(tx, session, unconfiguredStorage)
    expect(await reasonOf(noStorage.asset.listForDraft({ draftId: draft.id }))).toBe(
      'storage-unavailable',
    )
  })
})
