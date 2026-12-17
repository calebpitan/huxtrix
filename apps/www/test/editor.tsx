import { type ReactNode, useEffect, useRef } from 'react'

import {
  type Draft,
  TextEditorProvider,
  useTextEditor,
} from '@/compositions/editor/TextEditorProvider'

interface SeedDraftProps {
  draft: Partial<Draft>
}

/** Writes `draft` into the provider once, when it mounts. */
function SeedDraft({ draft }: SeedDraftProps) {
  const { updateDraft } = useTextEditor()
  const seededRef = useRef(false)

  useEffect(() => {
    if (seededRef.current) return
    seededRef.current = true
    updateDraft(draft)
  }, [draft, updateDraft])

  return null
}

/** Shows the draft as JSON in `data-testid="draft"`, for assertions on what a control wrote. */
export function DraftProbe() {
  const { draft } = useTextEditor()
  return <output data-testid="draft">{JSON.stringify(draft)}</output>
}

/** Reads the draft that {@link DraftProbe} renders. */
export function readDraft(element: HTMLElement): Draft {
  return JSON.parse(element.textContent ?? '{}') as Draft
}

interface EditorTestProviderProps {
  draft?: Partial<Draft>
  children: ReactNode
}

/** The real `TextEditorProvider`, starting from the default draft with `draft` applied. */
export function EditorTestProvider({ draft, children }: EditorTestProviderProps) {
  return (
    <TextEditorProvider>
      {draft ? <SeedDraft draft={draft} /> : null}
      {children}
      <DraftProbe />
    </TextEditorProvider>
  )
}
