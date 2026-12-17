import { cn } from '@/lib/utils'

export interface PostTagsProps {
  tags: string[]
  className?: string
}

/** A post's tags, in the author's order, as text: there is no tag page to link to yet. */
export function PostTags({ tags, className }: PostTagsProps) {
  if (tags.length === 0) return null

  return (
    <ul aria-label="Tags" className={cn('flex flex-wrap gap-2', className)}>
      {tags.map((tag) => (
        <li
          key={tag}
          className="bg-muted max-w-full rounded-full px-3 py-1 text-sm [overflow-wrap:anywhere]"
        >
          {tag}
        </li>
      ))}
    </ul>
  )
}
