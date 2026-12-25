import type { Metadata } from 'next'
import { forbidden, notFound, permanentRedirect } from 'next/navigation'

import { PageAppBar, PageLayout } from '@/compositions/layout'
import { PostView } from '@/compositions/post/PostView'

import { postMetadata } from './post-metadata'
import { readPostRoute } from './post-route'

interface Params {
  username: string
  segment: string
}

export interface PostPageProps {
  params: Promise<Params>
}

export async function generateMetadata({ params }: PostPageProps): Promise<Metadata> {
  const { username, segment } = await params
  return postMetadata(await readPostRoute(username, segment))
}

/**
 * A published post at `/<username>/<segment>`. Every refusal and redirect is answered before
 * anything renders, so its status code is the response's.
 */
export default async function PostPage({ params }: PostPageProps) {
  const { username, segment } = await params
  const route = await readPostRoute(username, segment)

  if (route.kind === 'forbidden') forbidden()
  if (route.kind !== 'post') notFound()
  // One address per post: an article's id, or a lower-case id, moves to it for good.
  if (route.requested !== route.canonical) permanentRedirect(route.canonical)

  return (
    <>
      <PageAppBar />
      <PageLayout>
        <PostView post={route.post} />
        <div />
      </PageLayout>
    </>
  )
}
