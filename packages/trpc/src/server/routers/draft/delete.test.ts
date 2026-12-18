import { type DatabaseSession, DraftRepository, ulid } from '@hux/datasource'
import { insertAsset, insertDraft, insertUser } from '@hux/datasource/testing'

import { describe, expect, onTestFinished } from 'vitest'

import { test } from '../../../../test/database'
import { createTestCaller, draftSave, testSession } from '../../../testing'

async function callerOf(tx: DatabaseSession, user: Parameters<typeof testSession>[0] | null) {
  const { caller, dispose } = await createTestCaller({
    db: tx,
    session: user ? testSession(user) : null,
  })
  onTestFinished(dispose)
  return caller
}

const notFound = { code: 'NOT_FOUND', cause: { reason: 'draft-not-found' } }

describe('draft.delete', () => {
  test('deletes the draft, answers nothing, and a second delete is draft-not-found', async ({
    tx,
  }) => {
    const user = await insertUser(tx)
    const draft = await insertDraft(tx, user.id)
    const caller = await callerOf(tx, user)

    expect(await caller.draft.delete({ id: draft.id })).toBeUndefined()
    expect(await new DraftRepository(tx).findOwned(draft.id, user.id)).toBeUndefined()
    await expect(caller.draft.delete({ id: draft.id })).rejects.toMatchObject(notFound)
  })

  test('a deleted draft frees its id: get answers none, and a first save creates it again', async ({
    tx,
  }) => {
    const user = await insertUser(tx)
    const draft = await insertDraft(tx, user.id)
    const caller = await callerOf(tx, user)

    await caller.draft.delete({ id: draft.id })

    expect(await caller.draft.get({ id: draft.id })).toEqual({ status: 'none' })
    expect(await caller.draft.save(draftSave(draft.id))).toMatchObject({
      status: 'saved',
      revision: 1,
    })
  })

  test("another author's draft is draft-not-found, and it stays", async ({ tx }) => {
    const owner = await insertUser(tx)
    const draft = await insertDraft(tx, owner.id)
    const caller = await callerOf(tx, await insertUser(tx))

    await expect(caller.draft.delete({ id: draft.id })).rejects.toMatchObject(notFound)
    expect(await new DraftRepository(tx).findOwned(draft.id, owner.id)).toBeDefined()
  })

  test("the draft's images keep their rows, with no draft", async ({ tx }) => {
    const user = await insertUser(tx)
    const draft = await insertDraft(tx, user.id)
    const asset = await insertAsset(tx, user.id, { draftId: draft.id })
    const caller = await callerOf(tx, user)

    await caller.draft.delete({ id: draft.id })

    const [row] = await tx.query.asset.findMany({ where: (a, { eq }) => eq(a.id, asset.id) })
    expect(row).toMatchObject({ id: asset.id, draftId: null })
  })

  test.for([
    ['a malformed id', { id: 'nope' }],
    ['an author id', { id: ulid(), authorId: ulid() }],
  ] as const)('refuses %s as BAD_REQUEST', async ([, input], { tx }) => {
    const caller = await callerOf(tx, await insertUser(tx))
    await expect(caller.draft.delete(input as never)).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    })
  })

  test("refuses the author's own id spelled in lower case as BAD_REQUEST", async ({ tx }) => {
    const user = await insertUser(tx)
    const draft = await insertDraft(tx, user.id)
    const caller = await callerOf(tx, user)

    await expect(caller.draft.delete({ id: draft.id.toLowerCase() })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    })
  })

  test('signed out, answers UNAUTHORIZED', async ({ tx }) => {
    const caller = await callerOf(tx, null)
    await expect(caller.draft.delete({ id: ulid() })).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    })
  })
})
