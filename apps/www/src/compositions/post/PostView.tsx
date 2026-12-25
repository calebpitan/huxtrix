import type { PostReadEntity } from '@hux/trpc'

import Image from 'next/image'

import { PostMediaGallery } from '@/compositions/card/PostMediaGallery'
import { cn } from '@/lib/utils'

import { PostBody } from './PostBody'
import { PostByline } from './PostByline'
import { PostTags } from './PostTags'

export interface PostViewProps {
  post: PostReadEntity
  className?: string
}

/**
 * A published post as its reader sees it. An article: cover, title, subtitle, byline, body and
 * tags. A short post: byline, its text with its line breaks, and its media. Drawn on the server.
 */
export function PostView({ post, className }: PostViewProps) {
  const root = cn(
    'mx-auto w-full min-w-0 max-w-[680px] px-4 py-6 [overflow-wrap:anywhere]',
    className,
  )

  if (post.type === 'post') {
    return (
      <article className={root}>
        <PostByline post={post} />
        <PostBody body={post.body} className="mt-4" />
        <PostMediaGallery urls={post.media.map((image) => image.url)} alt="" className="mt-4" />
        <PostTags tags={post.tags} className="mt-6" />
      </article>
    )
  }

  return (
    <article className={root}>
      {post.cover ? (
        <Image
          src={post.cover.url}
          alt=""
          width={post.cover.width}
          height={post.cover.height}
          unoptimized
          priority
          className="mb-6 h-auto w-full rounded-lg"
        />
      ) : null}
      <h1 className="text-3xl font-bold leading-tight tracking-tight sm:text-4xl">{post.title}</h1>
      {post.subtitle ? (
        <p className="text-muted-foreground mt-2 text-lg sm:text-xl">{post.subtitle}</p>
      ) : null}
      <PostByline post={post} className="mt-6" />
      <PostBody body={post.body} className="mt-8" />
      <PostTags tags={post.tags} className="mt-8" />
    </article>
  )
}
