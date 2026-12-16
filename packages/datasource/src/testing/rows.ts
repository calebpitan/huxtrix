import { AccountModel, AccountSSOProvider, AccountType, UserModel, ulid } from '../schema'
import type { Database, DatabaseSession } from '../type'

/** The root database or a transaction: anything rows can be inserted through. */
export type RowWriter = Pick<Database, 'insert'> | Pick<DatabaseSession, 'insert'>

export type UserRow = typeof UserModel.table.$inferSelect
export type UserRowInput = typeof UserModel.table.$inferInsert
export type AccountRow = typeof AccountModel.table.$inferSelect
export type AccountRowInput = typeof AccountModel.table.$inferInsert

/**
 * Inserts a `users` row and returns it as stored. Every column can be set through `overrides`.
 *
 * The defaults are unique within a database, because they derive from a fresh ULID: the id, the
 * email `user-<id>@example.test`, and the username `user_<id>`. Pass `username: null` for a user
 * who has not picked one. The timestamps default to the database's `now()`; set them for
 * deterministic assertions.
 */
export async function insertUser(
  db: RowWriter,
  overrides: Partial<UserRowInput> = {},
): Promise<UserRow> {
  const id = overrides.id ?? ulid()
  const key = id.toLowerCase()

  const [row] = await db
    .insert(UserModel.table)
    .values({
      email: `user-${key}@example.test`,
      username: `user_${key}`,
      ...overrides,
      id,
    })
    .returning()

  if (!row) throw new Error('insertUser: the insert returned no row')
  return row
}

/**
 * Inserts an `accounts` row linked to `userId` and returns it as stored. Every column can be set
 * through `overrides`. The default is a Google OIDC account whose `providerAccountId` derives from a
 * fresh ULID, so it is unique within a database.
 */
export async function insertAccount(
  db: RowWriter,
  userId: string,
  overrides: Partial<Omit<AccountRowInput, 'userId'>> = {},
): Promise<AccountRow> {
  const id = overrides.id ?? ulid()

  const [row] = await db
    .insert(AccountModel.table)
    .values({
      provider: AccountSSOProvider.google,
      providerAccountId: `google-${id.toLowerCase()}`,
      type: AccountType.oidc,
      ...overrides,
      id,
      userId,
    })
    .returning()

  if (!row) throw new Error('insertAccount: the insert returned no row')
  return row
}
