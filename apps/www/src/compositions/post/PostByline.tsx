import type { ReactNode } from 'react'

import { formatCalendarDate } from '@hux/content'
import type { PostReadEntity } from '@hux/trpc'

import Link from 'next/link'

import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { cn } from '@/lib/utils'

export interface PostBylineProps {
  post: Pick<PostReadEntity, 'author' | 'space' | 'publishedAt' | 'readingMinutes' | 'visibility'>
  className?: string
}

function initialsOf(name: string) {
  const letters = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => Array.from(part)[0] ?? '')
  return letters.join('').toUpperCase() || '?'
}

/**
 * Who wrote the post, where and when: the author's avatar and name linking to their profile, the
 * space as text, the date (the UTC calendar day, drawn on the server only) and the read time.
 */
export function PostByline({ post, className }: PostBylineProps) {
  const { author, space, publishedAt, readingMinutes, visibility } = post
  const name = author.names.name
  const profile = author.username ? `/${encodeURIComponent(author.username)}` : null
  const date = <time dateTime={publishedAt.toISOString()}>{formatCalendarDate(publishedAt)}</time>
  const details: Array<{ key: string; content: ReactNode }> = [
    ...(space ? [{ key: 'space', content: space.name }] : []),
    { key: 'date', content: date },
    ...(readingMinutes === null ? [] : [{ key: 'read', content: `${readingMinutes} min read` }]),
  ]

  const avatar = (
    <Avatar className="size-10">
      {author.avatar ? <AvatarImage src={author.avatar} alt="" /> : null}
      <AvatarFallback className="text-xs font-bold">{initialsOf(name)}</AvatarFallback>
    </Avatar>
  )

  return (
    <div className={cn('flex min-w-0 items-center gap-3', className)}>
      {profile ? (
        <Link href={profile} aria-hidden="true" tabIndex={-1}>
          {avatar}
        </Link>
      ) : (
        avatar
      )}
      <div className="min-w-0">
        <p className="truncate font-semibold">
          {profile ? (
            <Link href={profile} className="hover:underline">
              {name}
            </Link>
          ) : (
            name
          )}
        </p>
        <p className="text-muted-foreground flex flex-wrap gap-x-1.5 text-sm">
          {details.map(({ key, content }, index) => (
            <span key={key} className="[overflow-wrap:anywhere]">
              {index > 0 ? <span aria-hidden="true">· </span> : null}
              {content}
            </span>
          ))}
          {visibility === 'space' ? (
            <span className="bg-muted text-foreground rounded-full px-2 text-xs leading-5">
              Members only
            </span>
          ) : null}
        </p>
      </div>
    </div>
  )
}
