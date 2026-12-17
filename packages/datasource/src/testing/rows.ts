import { AccountModel, AccountSSOProvider, AccountType, SpaceModel, TagModel } from '../schema'
import { AssetModel, DraftModel, PostModel, PostType, UserModel, ulid } from '../schema'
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
export type DraftRow = typeof DraftModel.table.$inferSelect
export type DraftRowInput = typeof DraftModel.table.$inferInsert
export type PostRow = typeof PostModel.table.$inferSelect
export type PostRowInput = typeof PostModel.table.$inferInsert
export type AssetRow = typeof AssetModel.table.$inferSelect
export type AssetRowInput = typeof AssetModel.table.$inferInsert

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
  const [row] = await db.insert(SpaceModel.table).values(spaceRowInput(overrides)).returning()

  if (!row) throw new Error('insertSpace: the insert returned no row')
  return row
}

/**
 * Inserts many `spaces` rows in one statement and returns them as stored, in the order given. Pass
 * a count for rows with `insertSpace`'s defaults, or one `overrides` object per row. Use it rather
 * than `insertSpace` in a loop: one insert per row is slow on a busy machine.
 */
export async function insertSpaces(
  db: RowWriter,
  rows: number | Partial<SpaceRowInput>[],
): Promise<SpaceRow[]> {
  const values = manyRows(rows).map(spaceRowInput)
  if (values.length === 0) return []
  return db.insert(SpaceModel.table).values(values).returning()
}

function spaceRowInput(overrides: Partial<SpaceRowInput> = {}): SpaceRowInput {
  const id = overrides.id ?? ulid()
  const key = id.toLowerCase()
  return { slug: `space-${key}`, name: `Space ${key}`, ...overrides, id }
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
  const [row] = await db.insert(TagModel.table).values(tagRowInput(overrides)).returning()

  if (!row) throw new Error('insertTag: the insert returned no row')
  return row
}

/**
 * Inserts many `tags` rows in one statement and returns them as stored, in the order given. Pass a
 * count for rows with `insertTag`'s defaults, or one `overrides` object per row. Use it rather
 * than `insertTag` in a loop: one insert per row is slow on a busy machine.
 */
export async function insertTags(
  db: RowWriter,
  rows: number | Partial<TagRowInput>[],
): Promise<TagRow[]> {
  const values = manyRows(rows).map(tagRowInput)
  if (values.length === 0) return []
  return db.insert(TagModel.table).values(values).returning()
}

function tagRowInput(overrides: Partial<TagRowInput> = {}): TagRowInput {
  const id = overrides.id ?? ulid()
  const slug = overrides.slug ?? `tag-${id.toLowerCase()}`
  return { name: slug, ...overrides, slug, id }
}

function manyRows<Row>(rows: number | Partial<Row>[]): Partial<Row>[] {
  return typeof rows === 'number' ? Array.from({ length: rows }, () => ({})) : rows
}

/**
 * Inserts a `drafts` row for `authorId` and returns it as stored: an empty article draft at
 * revision 1, with the column defaults. Every column can be set through `overrides`.
 */
export async function insertDraft(
  db: RowWriter,
  authorId: string,
  overrides: Partial<Omit<DraftRowInput, 'authorId'>> = {},
): Promise<DraftRow> {
  const id = overrides.id ?? ulid()

  const [row] = await db
    .insert(DraftModel.table)
    .values({ ...overrides, id, authorId })
    .returning()

  if (!row) throw new Error('insertDraft: the insert returned no row')
  return row
}

/**
 * Inserts a `posts` row for `authorId` and returns it as stored. The default is a short post with
 * no space, visible to everyone: one paragraph, `Hello`, and a fresh `draftId`. Every column can be
 * set through `overrides`. For an article, see {@link insertArticle}.
 */
export async function insertPost(
  db: RowWriter,
  authorId: string,
  overrides: Partial<Omit<PostRowInput, 'authorId'>> = {},
): Promise<PostRow> {
  const id = overrides.id ?? ulid()

  const [row] = await db
    .insert(PostModel.table)
    .values({
      draftId: ulid(),
      type: PostType.post,
      body: [{ type: 'p', children: [{ text: 'Hello' }] }],
      bodyFormat: 1,
      bodyText: 'Hello',
      ...overrides,
      id,
      authorId,
    })
    .returning()

  if (!row) throw new Error('insertPost: the insert returned no row')
  return row
}

/**
 * Inserts an article by `authorId` in `spaceId`, with the title `Article <id>` and the slug
 * `article-<id>`, unique per author. Every other column as {@link insertPost}, and every column can
 * be set through `overrides`.
 */
export async function insertArticle(
  db: RowWriter,
  authorId: string,
  spaceId: string,
  overrides: Partial<Omit<PostRowInput, 'authorId'>> = {},
): Promise<PostRow> {
  const id = overrides.id ?? ulid()
  const key = id.toLowerCase()

  return insertPost(db, authorId, {
    type: PostType.article,
    title: `Article ${key}`,
    slug: `article-${key}`,
    spaceId,
    ...overrides,
    id,
  })
}

/**
 * Inserts an `assets` row owned by `ownerId` and returns it as stored. The default is a pending PNG
 * of one byte with no key, no draft, and no post. Nothing else is filled in: a ready asset needs
 * `{ status: 'ready', key, width, height }` and a refused one `{ status: 'refused',
 * refusalReason }`, or the database's checks refuse the row.
 */
export async function insertAsset(
  db: RowWriter,
  ownerId: string,
  overrides: Partial<Omit<AssetRowInput, 'ownerId'>> = {},
): Promise<AssetRow> {
  const id = overrides.id ?? ulid()

  const [row] = await db
    .insert(AssetModel.table)
    .values({ contentType: 'image/png', byteSize: 1, ...overrides, id, ownerId })
    .returning()

  if (!row) throw new Error('insertAsset: the insert returned no row')
  return row
}
