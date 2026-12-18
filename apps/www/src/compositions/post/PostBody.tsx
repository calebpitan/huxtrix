import type { ReadableBody } from '@hux/content'

import type { Value } from 'platejs'
import { createStaticEditor } from 'platejs/static'

import { EditorStatic } from '@/components/ui/editor-static'
import { cn } from '@/lib/utils'

import './katex-styles'
import { PostReaderKit, withKnownLanguages } from './post-reader-kit'

/** What the body says when it cannot be drawn. All the wording of the body in one place. */
export const POST_BODY_TEXT = {
  unreadable: 'This post was written in a format this page cannot show yet.',
  truncated: "The rest of this post can't be shown.",
}

interface PostBodyProps {
  /** The body as `post.get` answers it, already reduced by `readableBody` */
  body: ReadableBody
  className?: string
}

/**
 * A published post's body, drawn on the server. The nodes hold only what `readableBody` allows,
 * so the reader kit, which knows no other type, draws every one of them.
 */
export function PostBody({ body, className }: PostBodyProps) {
  if (body.status === 'unreadable') {
    return <p className={cn('text-muted-foreground', className)}>{POST_BODY_TEXT.unreadable}</p>
  }

  const editor = createStaticEditor({
    plugins: PostReaderKit,
    value: withKnownLanguages(body.nodes) as unknown as Value,
  })

  return (
    <div className={className}>
      <EditorStatic editor={editor} className="cursor-auto text-base leading-7" />
      {body.truncated && (
        <p className="text-muted-foreground mt-6 text-sm">{POST_BODY_TEXT.truncated}</p>
      )}
    </div>
  )
}
