import { AccountModel, AccountSSOProvider, AccountType, SpaceModel, TagModel } from '../schema'
import { UserModel, ulid } from '../schema'
import type { Database, DatabaseSession } from '../type'

/** The root database or a transaction: anything rows can be inserted through. */
export type RowWriter = Pick<Database, 'insert'> | Pick<DatabaseSession, 'insert'>

export type UserRow = typeof UserModel.table.$inferSelect
export type UserRowInput = typeof UserModel.table.$inferInsert
export type AccountRow = typeof AccountModel.table.$inferSelect
export type AccountRowInput = typeof AccountModel.table.$inferInsert
export type SpaceRow = typeof SpaceModel.table.$inferSelect
export type SpaceRowInput = typeof SpaceModel.table.$inferInsert
export type TagRow = typeof TagModel.table.$inferSelect
export type TagRowInput = typeof TagModel.table.$inferInsert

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

/**
 * Inserts a `spaces` row and returns it as stored. Every column can be set through `overrides`.
 *
 * The defaults derive from a fresh ULID, so they are unique within a database and never collide
 * with a seeded space: the slug `space-<id>` and the name `Space <id>`. The seven seeded spaces
 * are already in every test database; use this for one more.
 */
export async function insertSpace(
  db: RowWriter,
  overrides: Partial<SpaceRowInput> = {},
): Promise<SpaceRow> {
  const id = overrides.id ?? ulid()
  const key = id.toLowerCase()

  const [row] = await db
    .insert(SpaceModel.table)
    .values({ slug: `space-${key}`, name: `Space ${key}`, ...overrides, id })
    .returning()

  if (!row) throw new Error('insertSpace: the insert returned no row')
  return row
}

/**
 * Inserts a `tags` row and returns it as stored. Every column can be set through `overrides`.
 *
 * The default slug is `tag-<id>`, from a fresh ULID, so it is unique within a database and never
 * collides with a seeded tag. `name` defaults to the slug, as for every tag today.
 */
export async function insertTag(
  db: RowWriter,
  overrides: Partial<TagRowInput> = {},
): Promise<TagRow> {
  const id = overrides.id ?? ulid()
  const slug = overrides.slug ?? `tag-${id.toLowerCase()}`

  const [row] = await db
    .insert(TagModel.table)
    .values({ name: slug, ...overrides, slug, id })
    .returning()

  if (!row) throw new Error('insertTag: the insert returned no row')
  return row
}
