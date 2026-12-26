import { ErrorPageLayout, PageNotFoundState } from '@/compositions/error'
import { ProfileNotFoundState } from '@/compositions/error/ProfileNotFoundState'
import { readPathSegments } from '@/lib/path-segments'
import { isReservedPath } from '@/lib/reserved-paths'

export default async function ProfileNotFound() {
  // A not-found file gets no params: the username is the first segment of the path.
  const [segment = ''] = await readPathSegments()

  return (
    <ErrorPageLayout>
      {/* `[username]` also catches the app's own paths, such as `/search` before it has a page. */}
      {isReservedPath(segment) ? (
        <PageNotFoundState />
      ) : (
        <ProfileNotFoundState username={segment} />
      )}
    </ErrorPageLayout>
  )
}
