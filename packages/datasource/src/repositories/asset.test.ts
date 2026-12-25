import { describe, expect } from 'vitest'

import { test } from '../../test/database'
import { constraintViolation } from '../errors'
import { ulid } from '../schema'
import { insertAsset, insertDraft, insertPost, insertUser } from '../testing'
import type { DatabaseSession } from '../type'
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

  test('create writes only its four fields, whatever else reaches it at runtime', async ({
    tx,
  }) => {
    const user = await insertUser(tx)
    const draft = await insertDraft(tx, user.id)
    const smuggled = {
      ownerId: user.id,
      draftId: draft.id,
      contentType: 'image/png' as const,
      byteSize: 10,
      status: 'ready',
      key: 'i/smuggled.png',
      width: 1,
      height: 1,
    }

    const asset = await new AssetRepository(tx).create(smuggled)

    expect(asset).toMatchObject({ status: 'pending', key: null, width: null, height: null })
  })
})

describe('AssetRepository.attachToPost', () => {
  async function setup(tx: DatabaseSession) {
    const owner = await insertUser(tx)
    const draft = await insertDraft(tx, owner.id)
    const post = await insertPost(tx, owner.id, { draftId: draft.id })
    const ready = (overrides: Parameters<typeof insertAsset>[2] = {}) =>
      insertAsset(tx, owner.id, {
        status: 'ready',
        key: `i/${ulid()}.png`,
        width: 4,
        height: 3,
        draftId: draft.id,
        ...overrides,
      })
    return { owner, draft, post, ready, repo: new AssetRepository(tx) }
  }

  test("marks the owner's ready, unattached assets of this draft", async ({ tx }) => {
    const { owner, draft, post, ready, repo } = await setup(tx)
    const a = await ready()
    const b = await ready()

    const marked = await repo.attachToPost({
      postId: post.id,
      ownerId: owner.id,
      draftId: draft.id,
      assetIds: [a.id, b.id],
    })

    expect(marked.sort()).toEqual([a.id, b.id].sort())
    expect((await repo.findOwned(a.id, owner.id))?.postId).toBe(post.id)
    expect(
      await repo.attachToPost({
        postId: post.id,
        ownerId: owner.id,
        draftId: draft.id,
        assetIds: [],
      }),
    ).toEqual([])
  })

  test('skips, and leaves unchanged, an asset already attached to another post', async ({ tx }) => {
    const { owner, draft, post, ready, repo } = await setup(tx)
    const earlier = await insertPost(tx, owner.id)
    const taken = await ready({ postId: earlier.id })

    const marked = await repo.attachToPost({
      postId: post.id,
      ownerId: owner.id,
      draftId: draft.id,
      assetIds: [taken.id],
    })

    expect(marked).toEqual([])
    expect((await repo.findOwned(taken.id, owner.id))?.postId).toBe(earlier.id)
  })

  test('skips a pending and a refused asset', async ({ tx }) => {
    const { owner, draft, post, repo } = await setup(tx)
    const pending = await insertAsset(tx, owner.id, { draftId: draft.id })
    const refused = await insertAsset(tx, owner.id, {
      draftId: draft.id,
      status: 'refused',
      refusalReason: 'asset-too-large',
    })

    const marked = await repo.attachToPost({
      postId: post.id,
      ownerId: owner.id,
      draftId: draft.id,
      assetIds: [pending.id, refused.id],
    })

    expect(marked).toEqual([])
    expect((await repo.findOwned(pending.id, owner.id))?.postId).toBeNull()
    expect((await repo.findOwned(refused.id, owner.id))?.postId).toBeNull()
  })

  test("skips the owner's asset uploaded for another draft", async ({ tx }) => {
    const { owner, draft, post, ready, repo } = await setup(tx)
    const otherDraft = await insertDraft(tx, owner.id)
    const elsewhere = await ready({ draftId: otherDraft.id })

    const marked = await repo.attachToPost({
      postId: post.id,
      ownerId: owner.id,
      draftId: draft.id,
      assetIds: [elsewhere.id],
    })

    expect(marked).toEqual([])
    expect((await repo.findOwned(elsewhere.id, owner.id))?.postId).toBeNull()
  })

  test("skips another owner's asset", async ({ tx }) => {
    const { owner, draft, post, repo } = await setup(tx)
    const other = await insertUser(tx)
    const theirs = await insertAsset(tx, other.id, {
      status: 'ready',
      key: `i/${ulid()}.png`,
      width: 4,
      height: 3,
      draftId: draft.id,
    })

    const marked = await repo.attachToPost({
      postId: post.id,
      ownerId: owner.id,
      draftId: draft.id,
      assetIds: [theirs.id],
    })

    expect(marked).toEqual([])
    expect((await repo.findOwned(theirs.id, other.id))?.postId).toBeNull()
  })
})

describe('AssetRepository.readyForPost', () => {
  const ready = (key: string, extra = {}) => ({
    status: 'ready' as const,
    key,
    width: 640,
    height: 480,
    ...extra,
  })

  test("gives the post's ready images of its author, oldest first, at most the limit", async ({
    tx,
  }) => {
    const author = await insertUser(tx)
    const other = await insertUser(tx)
    const post = await insertPost(tx, author.id)
    const otherPost = await insertPost(tx, other.id)
    const t0 = new Date('2026-12-01T00:00:00.000Z')
    const at = (minutes: number) => new Date(t0.getTime() + minutes * 60_000)

    const first = await insertAsset(tx, author.id, {
      postId: post.id,
      createdAt: at(1),
      ...ready('i/a.png'),
    })
    const second = await insertAsset(tx, author.id, {
      postId: post.id,
      createdAt: at(2),
      ...ready('i/b.gif', { animated: true }),
    })
    await insertAsset(tx, author.id, { postId: post.id, createdAt: at(3), ...ready('i/c.png') })
    // Not this post's, not ready, or someone else's on this post: never read. The pending and the
    // refused asset hold a key and a size, so only the status keeps them out.
    await insertAsset(tx, author.id, { postId: otherPost.id, ...ready('i/d.png') })
    await insertAsset(tx, author.id, { postId: post.id })
    await insertAsset(tx, author.id, {
      postId: post.id,
      ...ready('i/pending.png'),
      status: 'pending',
    })
    await insertAsset(tx, author.id, {
      postId: post.id,
      ...ready('i/refused.png'),
      status: 'refused',
      refusalReason: 'asset-too-large',
    })
    await insertAsset(tx, other.id, { postId: post.id, ...ready('i/e.png') })

    const repo = new AssetRepository(tx)
    expect(await repo.readyForPost(post.id, author.id, 2)).toEqual([
      { id: first.id, key: 'i/a.png', width: 640, height: 480, animated: false },
      { id: second.id, key: 'i/b.gif', width: 640, height: 480, animated: true },
    ])
    expect(await repo.readyForPost(post.id, author.id, 10)).toHaveLength(3)
    expect(await repo.readyForPost(post.id, other.id, 10)).toEqual([
      expect.objectContaining({ key: 'i/e.png' }),
    ])
  })
})

describe('AssetRepository.lockUsableForDraft', () => {
  test('returns exactly the ids attachToPost would attach', async ({ tx }) => {
    const owner = await insertUser(tx)
    const other = await insertUser(tx)
    const draft = await insertDraft(tx, owner.id)
    const otherDraft = await insertDraft(tx, owner.id)
    const earlier = await insertPost(tx, owner.id)
    const ready = (ownerId: string, overrides: Parameters<typeof insertAsset>[2] = {}) =>
      insertAsset(tx, ownerId, {
        status: 'ready',
        key: `i/${ulid()}.png`,
        width: 4,
        height: 3,
        draftId: draft.id,
        ...overrides,
      })

    const usable = await ready(owner.id)
    const unusable = [
      (await ready(other.id)).id,
      (await insertAsset(tx, owner.id, { draftId: draft.id })).id,
      (
        await insertAsset(tx, owner.id, {
          draftId: draft.id,
          status: 'refused',
          refusalReason: 'asset-too-large',
        })
      ).id,
      (await ready(owner.id, { draftId: otherDraft.id })).id,
      (await ready(owner.id, { postId: earlier.id })).id,
      ulid(),
    ]
    const repo = new AssetRepository(tx)

    expect(await repo.lockUsableForDraft([usable.id, ...unusable], owner.id, draft.id)).toEqual([
      usable.id,
    ])
    expect(await repo.lockUsableForDraft([], owner.id, draft.id)).toEqual([])
  })
})

describe('AssetRepository.statusesForDraft', () => {
  test("answers the status of the owner's images of this draft on no post, and nothing else", async ({
    tx,
  }) => {
    const owner = await insertUser(tx)
    const draft = await insertDraft(tx, owner.id)
    const otherDraft = await insertDraft(tx, owner.id)
    const stranger = await insertUser(tx)
    const post = await insertPost(tx, owner.id)
    const ready = { status: 'ready' as const, key: `i/${ulid()}.png`, width: 4, height: 3 }

    const pending = await insertAsset(tx, owner.id, { draftId: draft.id })
    const usable = await insertAsset(tx, owner.id, { ...ready, draftId: draft.id })
    const refused = await insertAsset(tx, owner.id, {
      draftId: draft.id,
      status: 'refused',
      refusalReason: 'asset-too-large',
    })
    const elsewhere = await insertAsset(tx, owner.id, {
      ...ready,
      key: `i/${ulid()}.png`,
      draftId: otherDraft.id,
    })
    const attached = await insertAsset(tx, owner.id, {
      ...ready,
      key: `i/${ulid()}.png`,
      draftId: draft.id,
      postId: post.id,
    })
    const theirs = await insertAsset(tx, stranger.id, { ...ready, key: `i/${ulid()}.png` })
    const ids = [pending, usable, refused, elsewhere, attached, theirs].map((asset) => asset.id)

    const statuses = await new AssetRepository(tx).statusesForDraft(
      [...ids, ulid()],
      owner.id,
      draft.id,
    )

    expect(Object.fromEntries(statuses)).toEqual({
      [pending.id]: 'pending',
      [usable.id]: 'ready',
      [refused.id]: 'refused',
    })
    expect(await new AssetRepository(tx).statusesForDraft([], owner.id, draft.id)).toEqual(
      new Map(),
    )
  })
})
