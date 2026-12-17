import 'server-only'

import { cache } from 'react'

import { isValidUsername } from '@hux/content'
import { type PostReadEntity, errorReasonOf } from '@hux/trpc'
import { TRPCError } from '@trpc/server'

import { Links } from '@/lib/links'
import { isReservedPath } from '@/lib/reserved-paths'
import { ServerCallError, classifyRefusal } from '@/lib/trpc/refusal'
import { getServerTRPC } from '@/lib/trpc/server'

/** What one request for `/<username>/<segment>` comes to. */
export type PostRoute =
  /** A post this viewer may read, and the one address it has */
  | { kind: 'post'; post: PostReadEntity; canonical: string; requested: string }
  /** The first segment is one of the app's own paths: no call was made */
  | { kind: 'reserved' }
  | { kind: 'no-author'; username: string }
  | { kind: 'no-post'; username: string }
  | { kind: 'forbidden' }

/** A segment decoded, or `''` for a malformed escape, as `readPathSegments` decodes it. */
function decode(segment: string): string {
  try {
    return decodeURIComponent(segment)
  } catch {
    return ''
  }
}

/**
 * The outcome of one post address, by its decoded username and segment, read once per request:
 * the metadata, the page and the not-found file share it through React's `cache`, so `post.get`
 * is called at most once. An empty segment (a malformed escape) is no post, with no call.
 *
 * A failure that is not a refusal throws a `ServerCallError`, which holds nothing of the post.
 */
export const readDecodedPostRoute = cache(
  async (username: string, segment: string): Promise<PostRoute> => {
    if (isReservedPath(username)) return { kind: 'reserved' }
    // Never a username: nobody, with no call, as the profile page answers it.
    if (!isValidUsername(username)) return { kind: 'no-author', username }
    if (segment === '') return { kind: 'no-post', username }

    try {
      const post = await getServerTRPC().caller.post.get({ username, segment })
      const canonical = Links.post({
        username: post.author.username ?? username,
        type: post.type,
        id: post.id,
        slug: post.slug,
      })
      const requested = `/${encodeURIComponent(username)}/${encodeURIComponent(segment)}`
      return { kind: 'post', post, canonical, requested }
    } catch (error) {
      const refusal = classifyRefusal(error)
      if (refusal === 'forbidden') return { kind: 'forbidden' }
      if (refusal === 'not-found') {
        return errorReasonOf(error) === 'user-not-found'
          ? { kind: 'no-author', username }
          : { kind: 'no-post', username }
      }
      throw new ServerCallError(error instanceof TRPCError ? error.code : 'UNKNOWN')
    }
  },
)

/** The outcome of the page's params, which arrive percent-encoded. */
export function readPostRoute(rawUsername: string, rawSegment: string): Promise<PostRoute> {
  return readDecodedPostRoute(decode(rawUsername), decode(rawSegment))
}
