/**
 * Limits an author can reach, shared by the editor in the browser, the API on the server, and the
 * database's checks. The database keeps its own copy of each value (drizzle-kit cannot load this
 * package), and a test in `@hux/datasource` keeps every pair equal. Lengths count code points, as
 * the database's `char_length` does. The tag limits are in `./tag`.
 */

/** The longest title of a draft or a post. */
export const TITLE_MAX_LENGTH = 192

/** The longest subtitle of a draft or a post. */
export const SUBTITLE_MAX_LENGTH = 128

/** The longest excerpt of a post. */
export const EXCERPT_MAX_LENGTH = 300

/** The longest slug of an article. */
export const SLUG_MAX_LENGTH = 120

/**
 * What a slug looks like: lower-case ASCII letters and digits, in words joined by single hyphens.
 * One source string, valid both as a JavaScript `RegExp` and as a Postgres regular expression.
 */
export const SLUG_PATTERN = '^[a-z0-9]+(-[a-z0-9]+)*$'

/** The most images in a short post's gallery. */
export const MEDIA_LIMIT = 10

/** The format number written with a body today. A body read back may carry an older one. */
export const BODY_FORMAT = 1

/**
 * The largest body a draft save accepts, in UTF-8 bytes of the body as JSON. The request cap of the
 * API is twice this, so a body over it still reaches the save and is refused with its own reason.
 */
export const DRAFT_BODY_MAX_BYTES = 1_000_000

/** The deepest a draft body may nest, counted in arrays and objects from the body's own array. */
export const DRAFT_BODY_MAX_DEPTH = 128

/** The most drafts an author may hold. A first save past it is refused with `draft-limit-reached`. */
export const DRAFT_LIMIT = 200

const SLUG = new RegExp(SLUG_PATTERN)

/** True when `slug` has the shape and length the database accepts for an article's slug. */
export function isValidSlug(slug: string): boolean {
  return SLUG.test(slug) && Array.from(slug).length <= SLUG_MAX_LENGTH
}
