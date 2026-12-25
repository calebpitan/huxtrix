'use client'

import { useRef } from 'react'

import type { PublishField } from '@hux/trpc'

import { useTextEditor } from '@/compositions/editor/TextEditorProvider'

import { publishProblemText } from './problem-copy'
import { usePublishFocus, usePublishView } from './request'

interface PublishProblemSummaryProps {
  /** The fields this page has no control for: their problems are listed here */
  fields: readonly PublishField[]
}

/**
 * What the last publish of the draft left that no field on this page shows: the problems of
 * `fields`, and a notice (nothing saved, no answer, a conflict). After a refusal with no field on
 * the page, focus comes here.
 */
export function PublishProblemSummary({ fields }: PublishProblemSummaryProps) {
  const { draft } = useTextEditor()
  const { problems, notice } = usePublishView()
  const ref = useRef<HTMLDivElement>(null)
  const handleFocus = () => ref.current?.focus()
  usePublishFocus([...fields, 'summary'], handleFocus)

  const texts = [
    ...new Set(
      problems
        .filter((problem) => fields.includes(problem.field))
        .map((problem) => publishProblemText(problem, draft)),
    ),
  ]
  if (texts.length === 0 && !notice) return null

  return (
    <div
      ref={ref}
      tabIndex={-1}
      data-component="publish-problem-summary"
      className="border-destructive/40 text-foreground mx-2 my-2 flex flex-col gap-1 rounded-lg border px-4 py-3 text-sm outline-none"
    >
      {notice ? <p>{notice}</p> : null}
      {texts.map((text) => (
        <p key={text} className="text-destructive">
          {text}
        </p>
      ))}
    </div>
  )
}
