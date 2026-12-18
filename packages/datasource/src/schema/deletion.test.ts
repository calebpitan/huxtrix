import { describe, expect } from 'vitest'

import { test } from '../../test/database'
import { FOREIGN_KEY_VIOLATION, expectRefused } from '../../test/errors'
import { sql } from '../drizzle'
import { insertAccount, insertAsset, insertDraft, insertPost, insertUser } from '../testing'
import type { DatabaseSession } from '../type'

const deleteUser = (tx: DatabaseSession, id: string) =>
  tx.transaction((sp) => sp.execute(sql`DELETE FROM users WHERE id = ${id}`))

/**
 * Deleting a user who has content is blocked. A cascade would remove the `assets` rows and leave
 * their objects in the bucket, where nothing points at them.
 */
describe('deleting a user', () => {
  test('is refused while they have a draft', async ({ tx }) => {
    const user = await insertUser(tx)
    await insertDraft(tx, user.id)
    await expectRefused(deleteUser(tx, user.id), FOREIGN_KEY_VIOLATION, 'fk_drafts_author_id_users')
  })

  test('is refused while they have a post', async ({ tx }) => {
    const user = await insertUser(tx)
    await insertPost(tx, user.id)
    await expectRefused(deleteUser(tx, user.id), FOREIGN_KEY_VIOLATION, 'fk_posts_author_id_users')
  })

  test('is refused while they have an asset', async ({ tx }) => {
    const user = await insertUser(tx)
    await insertAsset(tx, user.id)
    await expectRefused(deleteUser(tx, user.id), FOREIGN_KEY_VIOLATION, 'fk_assets_owner_id_users')
  })

  test('with no content, removes them and their accounts', async ({ tx }) => {
    const user = await insertUser(tx)
    await insertAccount(tx, user.id)

    await deleteUser(tx, user.id)

    const [left] = await tx.execute<{ users: number; accounts: number }>(sql`
      SELECT (SELECT count(*)::int FROM users WHERE id = ${user.id}) AS users,
             (SELECT count(*)::int FROM accounts WHERE user_id = ${user.id}) AS accounts`)
    expect(left).toEqual({ users: 0, accounts: 0 })
  })
})
