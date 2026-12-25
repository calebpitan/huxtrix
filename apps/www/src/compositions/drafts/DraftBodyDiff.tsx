'use client'

import { useEffect, useMemo, useState } from 'react'

import { countWords, platePlainText } from '@hux/content'

import type { Value } from 'platejs'
import { createStaticEditor } from 'platejs/static'

import { EditorStatic } from '@/components/ui/editor-static'
import { CONFLICT_COPY } from '@/compositions/editor/draft-save-copy'

import { type BodyComparison, collapseUnchanged, compareBodies } from './draft-compare'
import { DraftDiffKit } from './draft-diff-kit'

interface DraftBodyDiffProps {
  /** The saved copy's body, as stored */
  saved: unknown
  /** This device's body, as nodes; `undefined` when the page cannot read it */
  device: unknown
  /** Set to throw from the comparison, for a test of what the dialog shows then */
  compare?: (saved: unknown, device: unknown) => BodyComparison
}

const wordsOf = (body: unknown) => countWords(Array.isArray(body) ? platePlainText(body) : '')

/**
 * The body of each side, compared, as one document marked by side. The comparison runs after the
 * dialog is drawn (a long article can take half a second), with "Comparing…" said until then. One
 * it cannot make shows each side's word count instead; the choices still work.
 */
export function DraftBodyDiff({ saved, device, compare = compareBodies }: DraftBodyDiffProps) {
  const [made, setMade] = useState<{
    saved: unknown
    device: unknown
    result: BodyComparison
  } | null>(null)
  const result = made && made.saved === saved && made.device === device ? made.result : null

  useEffect(() => {
    const timer = setTimeout(() => {
      let next: BodyComparison
      try {
        next = compare(saved, device)
      } catch {
        next = { kind: 'unavailable' }
      }
      setMade({ saved, device, result: next })
    }, 0)
    return () => {
      clearTimeout(timer)
    }
  }, [compare, device, saved])

  const editor = useMemo(
    () =>
      result?.kind === 'compared'
        ? createStaticEditor({
            plugins: DraftDiffKit,
            // A long article shows what changed with one block around it, not every paragraph.
            value: collapseUnchanged(result.nodes) as Value,
          })
        : null,
    [result],
  )

  if (!result) {
    return (
      <p role="status" className="text-muted-foreground text-sm">
        {CONFLICT_COPY.comparing}
      </p>
    )
  }
  if (result.kind === 'same') {
    return <p className="text-muted-foreground text-sm">{CONFLICT_COPY.sameBody}</p>
  }
  if (result.kind === 'unavailable' || !editor) {
    return (
      <div className="text-sm" data-component="body-not-compared">
        <p>{CONFLICT_COPY.cannotCompare}</p>
        <dl className="text-muted-foreground mt-1 grid grid-cols-[auto_1fr] gap-x-3">
          <dt>{CONFLICT_COPY.device}</dt>
          <dd>{CONFLICT_COPY.words(wordsOf(device))}</dd>
          <dt>{CONFLICT_COPY.saved}</dt>
          <dd>{CONFLICT_COPY.words(wordsOf(saved))}</dd>
        </dl>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-2">
      <p className="text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
        <span>{CONFLICT_COPY.legend}</span>
        <ins className="bg-emerald-500/15 px-1 underline decoration-2 underline-offset-4">
          {CONFLICT_COPY.onlyDevice}
        </ins>
        <del className="bg-rose-500/15 px-1 line-through decoration-2">
          {CONFLICT_COPY.onlySaved}
        </del>
      </p>
      <EditorStatic
        editor={editor}
        className="cursor-auto rounded-md border p-3 text-sm leading-6"
        data-component="body-diff"
      />
    </div>
  )
}
