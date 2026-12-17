import type { ReactNode } from 'react'

import { DraftScope } from '@/compositions/editor/DraftScope'
import {
  type Draft,
  TextEditorProvider,
  useTextEditor,
} from '@/compositions/editor/TextEditorProvider'
import { type DraftCopy, initialDraft } from '@/compositions/editor/draft-store'

/** Shows the draft as JSON in `data-testid="draft"`, for assertions on what a control wrote. */
export function DraftProbe() {
  const { draft } = useTextEditor()
  return <output data-testid="draft">{JSON.stringify(draft)}</output>
}

/** Reads the draft that {@link DraftProbe} renders. */
export function readDraft(element: HTMLElement): Draft {
  return JSON.parse(element.textContent ?? '{}') as Draft
}

/** A server copy of `draft`, applied over the default draft, as a scope's `initial`. */
export function draftCopy(draft: Partial<Draft>, revision = 1): DraftCopy {
  return {
    draft: { ...initialDraft, ...draft },
    revision,
    stored: { coverAssetId: null, media: [] },
    bodyIssue: null,
  }
}

interface EditorTestProviderProps {
  draft?: Partial<Draft>
  /** The scope's draft id. `null`, the default, is the new draft of `/create`. */
  draftId?: string | null
  children: ReactNode
}

/**
 * The real `TextEditorProvider` with one `DraftScope`, whose draft starts as the default draft
 * with `draft` applied, given as the scope's `initial` copy.
 */
export function EditorTestProvider({ draft, draftId = null, children }: EditorTestProviderProps) {
  return (
    <TextEditorProvider>
      <DraftScope draftId={draftId} initial={draft ? draftCopy(draft) : undefined} page>
        {children}
        <DraftProbe />
      </DraftScope>
    </TextEditorProvider>
  )
}
