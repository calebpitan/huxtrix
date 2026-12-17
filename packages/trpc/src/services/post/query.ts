import {
  type ReadableImageSource,
  SLUG_MAX_LENGTH,
  isValidSlug,
  readableBody,
  readingMinutes,
} from '@hux/content'
import type { PostImageRow, PublishedPostAddress, ReadablePostRow } from '@hux/datasource'

import { Effect } from 'effect'
import z from 'zod'

import type { PostReadEntity, ReadableImageEntity } from '../../entities/post'
import { UserReadEntityMapper } from '../../entities/user'
import { PostMembersOnlyError } from '../../server/errors/post/members-only'
import { PostNotFoundError } from '../../server/errors/post/not-found'
import { assetPublicUrl } from '../image-url'
import { AssetRepositoryDep, PostRepositoryDep, PostTagRepositoryDep } from '../injection'
import { findUserByUsername, userNotFoundByUsername } from '../user/query'

/**
 * The address a reader asked for, as the page decoded it from the URL: any strings. No length or
 * pattern is checked here: an address that cannot exist is answered as not found by the query,
 * never refused as bad input.
 */
export const PostAddressInput = z.object({
  username: z.string(),
  segment: z.string(),
})

export type PostAddressInput = z.infer<typeof PostAddressInput>

/**
 * The most images read for one post. A body that names more shows the rest as missing. The
 * article editor has no image limit today; a post with this many is far past any real one.
 */
export const POST_IMAGE_READ_LIMIT = 200

/** A post id as it appears in an address: a ULID, either case. Length is checked first. */
const ULID_SEGMENT = /^[0-9A-HJKMNP-TV-Za-hjkmnp-tv-z]{26}$/

/**
 * Where to look for a post: an article by slug, a post by id, both (a lower-case id is also a
 * possible slug), or nowhere. Lengths are checked
 * before any pattern, and both patterns read each character once.
 */
export function postAddressOf(segment: string): PublishedPostAddress | null {
  const slug = segment.length <= SLUG_MAX_LENGTH && isValidSlug(segment) ? segment : undefined
  const id = segment.length === 26 && ULID_SEGMENT.test(segment) ? segment.toUpperCase() : undefined
  if (slug !== undefined) return id === undefined ? { slug } : { slug, id }
  return id === undefined ? null : { id }
}

function imageOf(row: PostImageRow | undefined): ReadableImageEntity | null {
  if (row?.width == null || row.height === null || row.width < 1 || row.height < 1) return null
  const url = assetPublicUrl(row.key)
  return url === null ? null : { url, width: row.width, height: row.height, animated: row.animated }
}

function toEntity(
  post: ReadablePostRow,
  author: PostReadEntity['author'],
  tags: string[],
  images: PostImageRow[],
): PostReadEntity {
  const byId = new Map(images.map((row) => [row.id, row]))
  const sources = new Map<string, ReadableImageSource>()
  for (const row of images) {
    const image = imageOf(row)
    if (image) sources.set(row.id, image)
  }

  return {
    id: post.id,
    type: post.type,
    slug: post.slug,
    title: post.title,
    subtitle: post.subtitle,
    excerpt: post.excerpt,
    body: readableBody(post.body, post.bodyFormat, sources),
    wordCount: post.wordCount,
    readingMinutes: post.type === 'article' ? readingMinutes(post.wordCount) : null,
    publishedAt: post.publishedAt,
    visibility: post.visibility,
    author,
    space: post.spaceName === null ? null : { name: post.spaceName },
    tags,
    cover: post.coverAssetId === null ? null : imageOf(byId.get(post.coverAssetId)),
    media: post.media.flatMap((id) => {
      const image = imageOf(byId.get(id))
      return image ? [image] : []
    }),
  }
}

/**
 * One published post as `viewerId` may see it, or a tagged refusal. The only reader of a published
 * post. `viewerId` comes from the session, never from input.
 *
 * 1. The author, by the same lookup as the profile page: `user-not-found` for a name that cannot
 *    be one (no query), nobody, or a deleted account.
 * 2. The address: a segment that is neither a possible slug nor a ULID is `post-not-found`, with
 *    no query.
 * 3. One statement decides whether the post is there and whether this viewer may read it
 *    (`PostReadRule` in `@hux/datasource`). A refusal is answered before anything of the post is
 *    read or mapped: `post-members-only` carries nothing of it.
 * 4. Only then its tags and images, and the body reduced to what a reader sees.
 */
export function queryPublishedPost(input: PostAddressInput, viewerId: string | null) {
  return Effect.gen(function* () {
    const user = yield* findUserByUsername(input.username)
    if (!user) return yield* Effect.fail(userNotFoundByUsername(input.username))

    const address = postAddressOf(input.segment)
    if (!address) return yield* Effect.fail(new PostNotFoundError())

    const posts = yield* PostRepositoryDep
    const read = yield* Effect.promise(() => posts.findPublished(user.id, address, viewerId))
    if (read.verdict === 'not-found') return yield* Effect.fail(new PostNotFoundError())
    if (read.verdict === 'members-only') return yield* Effect.fail(new PostMembersOnlyError())

    const post = read.post
    const postTags = yield* PostTagRepositoryDep
    const assets = yield* AssetRepositoryDep
    const [tags, images] = yield* Effect.promise(() =>
      Promise.all([
        postTags.tagNamesOf(post.id),
        assets.readyForPost(post.id, post.authorId, POST_IMAGE_READ_LIMIT),
      ]),
    )

    return toEntity(post, UserReadEntityMapper.publicFromDict(user), tags, images)
  })
}
