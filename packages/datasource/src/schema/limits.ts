/**
 * The values the database's checks use. drizzle-kit loads the schema without the `@hux/source`
 * export condition, so nothing under `schema/` may import `@hux/content`. The limits an author can
 * reach are copied here from `@hux/content`, and `limits.test.ts` keeps every copy equal to its
 * source. The rest are known only to the database. Lengths count code points (`char_length`).
 */

/** Copy of `TITLE_MAX_LENGTH` in `@hux/content`. */
export const TITLE_MAX_LENGTH = 192
/** Copy of `SUBTITLE_MAX_LENGTH` in `@hux/content`. */
export const SUBTITLE_MAX_LENGTH = 128
/** Copy of `EXCERPT_MAX_LENGTH` in `@hux/content`. */
export const EXCERPT_MAX_LENGTH = 300
/** Copy of `SLUG_MAX_LENGTH` in `@hux/content`. */
export const SLUG_MAX_LENGTH = 120
/** Copy of `SLUG_PATTERN` in `@hux/content`. */
export const SLUG_PATTERN = '^[a-z0-9]+(-[a-z0-9]+)*$'
/** Copy of `MEDIA_LIMIT` in `@hux/content`. */
export const MEDIA_LIMIT = 10
/** Copy of `TAG_LIMIT` in `@hux/content`. */
export const TAG_LIMIT = 5

/** The longest save id a draft records. Only the database and the API see it. */
export const SAVE_ID_MAX_LENGTH = 64
/** The longest object key of an asset: `i/`, a random token, an extension. */
export const ASSET_KEY_MAX_LENGTH = 64
/** The longest refusal code of an asset, such as `asset-too-large`. */
export const REFUSAL_REASON_MAX_LENGTH = 64

/** @enum What a draft or a post is. */
export const PostType = {
  post: 'post',
  article: 'article',
} as const
export type PostType = (typeof PostType)[keyof typeof PostType]

/** @enum Who may see a post: everyone, or only the members of its space. */
export const Visibility = {
  everyone: 'everyone',
  space: 'space',
} as const
export type Visibility = (typeof Visibility)[keyof typeof Visibility]

/**
 * @enum Where an asset is. `pending` until the server has checked the upload, then `ready`, or
 * `refused` when a check failed. A new status is added here, and `yarn ds:generate` rewrites
 * `ck_assets_status` in one migration.
 */
export const AssetStatus = {
  pending: 'pending',
  ready: 'ready',
  refused: 'refused',
} as const
export type AssetStatus = (typeof AssetStatus)[keyof typeof AssetStatus]

/** The image types an asset may hold. No SVG. */
export const ASSET_CONTENT_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'] as const
export type AssetContentType = (typeof ASSET_CONTENT_TYPES)[number]

/** `'a', 'b'` for an `IN (...)` list inside a check. Only for the constants of this module. */
export function sqlList(values: readonly string[]): string {
  return values.map((v) => `'${v.replaceAll("'", "''")}'`).join(', ')
}
