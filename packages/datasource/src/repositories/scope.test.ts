import { describe, expect } from 'vitest'

import { test } from '../../test/database'
import { AssetRepository } from './asset'
import { DraftRepository } from './draft'
import { PostRepository } from './post'

/**
 * The repositories the API sees offer no read, update, or delete by id alone (#64 was an update by
 * id with no owner). Each `@ts-expect-error` below fails `yarn typecheck` the day one of these
 * methods appears.
 */
describe('the API-facing repositories', () => {
  test('offer no unscoped access to drafts', ({ tx }) => {
    const drafts = new DraftRepository(tx)
    // @ts-expect-error a draft is never read by id alone
    expect(drafts.find).toBeUndefined()
    // @ts-expect-error a draft is never read by id alone
    expect(drafts.one).toBeUndefined()
    // @ts-expect-error drafts are never listed across authors
    expect(drafts.findall).toBeUndefined()
    // @ts-expect-error a draft's existence is never checked by id alone
    expect(drafts.exists).toBeUndefined()
    // @ts-expect-error a draft is never updated by id alone
    expect(drafts.update).toBeUndefined()
    // @ts-expect-error a draft is never deleted by id alone
    expect(drafts.delete).toBeUndefined()
    // @ts-expect-error the session stays inside the repository
    expect(drafts.session).toBeUndefined()
  })

  test('offer no unscoped access to assets', ({ tx }) => {
    const assets = new AssetRepository(tx)
    // @ts-expect-error an asset is never read by id alone
    expect(assets.find).toBeUndefined()
    // @ts-expect-error an asset is never read by id alone
    expect(assets.one).toBeUndefined()
    // @ts-expect-error assets are never listed across owners
    expect(assets.findall).toBeUndefined()
    // @ts-expect-error an asset's existence is never checked by id alone
    expect(assets.exists).toBeUndefined()
    // @ts-expect-error an asset is never updated by id alone
    expect(assets.update).toBeUndefined()
    // @ts-expect-error an asset is never deleted by id alone
    expect(assets.delete).toBeUndefined()
  })

  test('offer no update or delete of posts', ({ tx }) => {
    const posts = new PostRepository(tx)
    // @ts-expect-error a post is never updated by id alone
    expect(posts.update).toBeUndefined()
    // @ts-expect-error a post is never deleted by id alone
    expect(posts.delete).toBeUndefined()
    expect(typeof posts.find).toBe('function')
  })
})
