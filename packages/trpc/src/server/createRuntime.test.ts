import { ulid } from '@hux/datasource'
import { insertUser } from '@hux/datasource/testing'

import { Context } from 'effect'
import { describe, expect } from 'vitest'

import { test } from '../../test/database'
import {
  AssetRepositoryDep,
  DraftRepositoryDep,
  PostRepositoryDep,
  PostTagRepositoryDep,
} from '../services/injection'
import { createSessionContext } from './createRuntime'

describe('createSessionContext', () => {
  test("provides the draft, post, post tag, and asset repositories on the call's session", async ({
    tx,
  }) => {
    const user = await insertUser(tx)
    const context = createSessionContext(tx)

    const drafts = Context.get(context, DraftRepositoryDep)
    const id = ulid()
    const saved = await drafts.save({
      id,
      authorId: user.id,
      baseRevision: 0,
      saveId: 's1',
      changes: {},
    })

    expect(saved.kind).toBe('applied')
    expect(await Context.get(context, PostRepositoryDep).findByDraftId(user.id, id)).toBeUndefined()
    expect(await Context.get(context, PostTagRepositoryDep).tagIdsOf(ulid())).toEqual([])
    expect(
      await Context.get(context, AssetRepositoryDep).findOwned(ulid(), user.id),
    ).toBeUndefined()
  })
})
