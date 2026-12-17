import { type DatabaseSession, DraftRepository, ulid } from '@hux/datasource'
import { insertDraft, insertPost, insertUser } from '@hux/datasource/testing'

import { describe, expect, onTestFinished } from 'vitest'

import { test } from '../../../../test/database'
import { createTestCaller, draftSave, testSession } from '../../../testing'

// What draft.get and a first draft.save answer for one id, by who holds it. The two must agree: a
// `none` from get is an id a first save creates, and an id someone else holds is draft-not-found
// from both.

async function callerOf(tx: DatabaseSession, user: Parameters<typeof testSession>[0]) {
  const { caller, dispose } = await createTestCaller({ db: tx, session: testSession(user) })
  onTestFinished(dispose)
  return caller
}

const notFound = { code: 'NOT_FOUND', cause: { reason: 'draft-not-found' } }

describe('draft.get and a first draft.save, by who holds the id', () => {
  test('a free id: get answers none, and a first save creates the draft', async ({ tx }) => {
    const me = await insertUser(tx)
    const caller = await callerOf(tx, me)
    const id = ulid()

    expect(await caller.draft.get({ id })).toEqual({ status: 'none' })
    expect(await caller.draft.save(draftSave(id))).toMatchObject({ status: 'saved', revision: 1 })
    expect(await caller.draft.get({ id })).toMatchObject({ status: 'draft', draft: { id } })
  })

  test("the caller's draft: get answers it, and a first save on it is a conflict", async ({
    tx,
  }) => {
    const me = await insertUser(tx)
    const caller = await callerOf(tx, me)
    const draft = await insertDraft(tx, me.id, { title: 'Mine' })

    expect(await caller.draft.get({ id: draft.id })).toMatchObject({
      status: 'draft',
      draft: { title: 'Mine' },
    })
    expect(await caller.draft.save(draftSave(draft.id))).toMatchObject({
      status: 'conflict',
      draft: { title: 'Mine' },
    })
  })

  test("the caller's published draft: get answers published, a first save draft-published", async ({
    tx,
  }) => {
    const me = await insertUser(tx)
    const caller = await callerOf(tx, me)
    const post = await insertPost(tx, me.id)

    expect(await caller.draft.get({ id: post.draftId })).toMatchObject({
      status: 'published',
      post: { id: post.id },
    })
    await expect(caller.draft.save(draftSave(post.draftId))).rejects.toMatchObject({
      code: 'NOT_FOUND',
      cause: { reason: 'draft-published' },
    })
  })

  test("another author's draft: draft-not-found from get, save and delete, and theirs is unchanged", async ({
    tx,
  }) => {
    const owner = await insertUser(tx)
    const draft = await insertDraft(tx, owner.id, { title: 'Theirs' })
    const caller = await callerOf(tx, await insertUser(tx))
    const before = await new DraftRepository(tx).findOwned(draft.id, owner.id)

    await expect(caller.draft.get({ id: draft.id })).rejects.toMatchObject(notFound)
    await expect(caller.draft.save(draftSave(draft.id))).rejects.toMatchObject(notFound)
    await expect(
      caller.draft.save(draftSave(draft.id, { baseRevision: 1, changes: { title: 'Mine' } })),
    ).rejects.toMatchObject(notFound)
    await expect(caller.draft.delete({ id: draft.id })).rejects.toMatchObject(notFound)

    expect(await new DraftRepository(tx).findOwned(draft.id, owner.id)).toEqual(before)
  })

  test("another author's published draft: draft-not-found from get, save and delete, no draft created", async ({
    tx,
  }) => {
    const owner = await insertUser(tx)
    const post = await insertPost(tx, owner.id)
    const me = await insertUser(tx)
    const caller = await callerOf(tx, me)

    await expect(caller.draft.get({ id: post.draftId })).rejects.toMatchObject(notFound)
    await expect(caller.draft.save(draftSave(post.draftId))).rejects.toMatchObject(notFound)
    await expect(caller.draft.delete({ id: post.draftId })).rejects.toMatchObject(notFound)
    expect(await new DraftRepository(tx).findOwned(post.draftId, me.id)).toBeUndefined()
  })
})
