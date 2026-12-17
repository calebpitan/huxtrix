import { describe, expect } from 'vitest'

import { test } from '../../test/database'
import { constraintViolation } from '../errors'
import { ulid } from '../schema'
import { insertAsset, insertDraft, insertPost, insertUser } from '../testing'
import { AssetRepository } from './asset'

describe('AssetRepository', () => {
  test('create records a pending asset with no key for an existing draft', async ({ tx }) => {
    const user = await insertUser(tx)
    const draft = await insertDraft(tx, user.id)

    const asset = await new AssetRepository(tx).create({
      ownerId: user.id,
      draftId: draft.id,
      contentType: 'image/jpeg',
      byteSize: 2048,
    })

    expect(asset).toMatchObject({
      ownerId: user.id,
      draftId: draft.id,
      status: 'pending',
      key: null,
      contentType: 'image/jpeg',
      byteSize: 2048,
    })
  })

  test('create is refused for a draft that has no row', async ({ tx }) => {
    const user = await insertUser(tx)
    const error = await tx
      .transaction((sp) =>
        new AssetRepository(sp).create({
          ownerId: user.id,
          draftId: ulid(),
          contentType: 'image/png',
          byteSize: 1,
        }),
      )
      .catch((reason: unknown) => reason)

    expect(constraintViolation(error)).toEqual({
      code: '23503',
      constraint: 'fk_assets_draft_id_drafts',
    })
  })

  test("findOwned refuses another owner's asset", async ({ tx }) => {
    const owner = await insertUser(tx)
    const other = await insertUser(tx)
    const asset = await insertAsset(tx, owner.id)
    const repo = new AssetRepository(tx)

    expect(await repo.findOwned(asset.id, other.id)).toBeUndefined()
    expect((await repo.findOwned(asset.id, owner.id))?.id).toBe(asset.id)
  })

  test("attachToPost marks the owner's assets only", async ({ tx }) => {
    const owner = await insertUser(tx)
    const other = await insertUser(tx)
    const post = await insertPost(tx, owner.id)
    const mine = await insertAsset(tx, owner.id)
    const theirs = await insertAsset(tx, other.id)
    const repo = new AssetRepository(tx)

    expect(await repo.attachToPost(post.id, owner.id, [mine.id, theirs.id])).toEqual([mine.id])
    expect((await repo.findOwned(mine.id, owner.id))?.postId).toBe(post.id)
    expect((await repo.findOwned(theirs.id, other.id))?.postId).toBeNull()
    expect(await repo.attachToPost(post.id, owner.id, [])).toEqual([])
  })
})
