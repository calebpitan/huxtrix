'use client'

import type { PublishField } from '@hux/trpc'

import { useTextEditor } from '@/compositions/editor/TextEditorProvider'
import { cn } from '@/lib/utils'

import { UPLOAD_FAILED_TEXT, publishProblemText } from './problem-copy'
import { publishProblemId, usePublishField } from './request'

interface PublishFieldProblemsProps {
  field: PublishField
  /** Focuses the field after a refusal; `null` when the field cannot take focus itself */
  focus?: (() => void) | null
  className?: string
}

/**
 * Why the last publish refused one field, beside it. Its id is the field's `aria-describedby`
 * (`usePublishField`). Renders nothing while the field has no problem. Not a live region: the
 * publish announcer speaks for the refusal once.
 */
export function PublishFieldProblems({
  field,
  focus = null,
  className,
}: PublishFieldProblemsProps) {
  const { draft } = useTextEditor()
  const { problems, uploadFailed } = usePublishField(field, focus)
  if (problems.length === 0 && !uploadFailed) return null

  const texts = [
    ...new Set([
      ...problems.map((problem) => publishProblemText(problem, draft)),
      ...(uploadFailed ? [UPLOAD_FAILED_TEXT] : []),
    ]),
  ]

  return (
    <div
      id={publishProblemId(field)}
      data-component="publish-field-problems"
      className={cn('text-destructive flex flex-col gap-1 text-sm', className)}
    >
      {texts.map((text) => (
        <p key={text}>{text}</p>
      ))}
    </div>
  )
}
