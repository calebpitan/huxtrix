import { ErrorPageLayout, PageNotFoundState } from '@/compositions/error'
import { PostNotFoundState } from '@/compositions/error/PostNotFoundState'
import { ProfileNotFoundState } from '@/compositions/error/ProfileNotFoundState'
import { readPathSegments } from '@/lib/path-segments'

import { readDecodedPostRoute } from './post-route'

/**
 * The 404 of a post address: the page 404 for one of the app's own paths, the profile 404 when the
 * author is not found, and the post 404 otherwise. It reads the outcome the page already read, so
 * it makes no call of its own.
 */
export default async function PostNotFound() {
  // A not-found file gets no params: they are read from the path, split and then decoded.
  const [username = '', segment = ''] = await readPathSegments()
  const route = await readDecodedPostRoute(username, segment)

  return (
    <ErrorPageLayout>
      {route.kind === 'reserved' ? (
        <PageNotFoundState />
      ) : route.kind === 'no-author' ? (
        <ProfileNotFoundState username={route.username} />
      ) : (
        <PostNotFoundState username={username} />
      )}
    </ErrorPageLayout>
  )
}
