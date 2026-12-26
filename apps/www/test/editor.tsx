import { type ReactNode, useEffect } from 'react'

import { DraftScope } from '@/compositions/editor/DraftScope'
import {
  type Draft,
  TextEditorProvider,
  useDraftStore,
  useTextEditor,
} from '@/compositions/editor/TextEditorProvider'
import {
  type DraftBodyIssue,
  type DraftCopy,
  type DraftStore,
  initialDraft,
} from '@/compositions/editor/draft-store'
import type { ImageUploadDeps } from '@/compositions/editor/session-images'
import type { ImageListing } from '@/lib/uploads/images'

/** Shows the draft as JSON in `data-testid="draft"`, for assertions on what a control wrote. */
export function DraftProbe() {
  const { draft } = useTextEditor()
  return <output data-testid="draft">{JSON.stringify(draft)}</output>
}

/**
 * A component that hands the provider's store to the test once mounted, and the reader of it:
 * render `<StoreProbe />` inside a `TextEditorProvider`, then call `heldStore()`.
 */
export function createStoreProbe() {
  const held: { store?: DraftStore } = {}

  function StoreProbe() {
    const store = useDraftStore()
    useEffect(() => {
      held.store = store
    }, [store])
    return null
  }

  function heldStore(): DraftStore {
    if (!held.store) throw new Error('The store probe did not mount')
    return held.store
  }

  return { StoreProbe, heldStore }
}

/** Reads the draft that {@link DraftProbe} renders. */
export function readDraft(element: HTMLElement): Draft {
  return JSON.parse(element.textContent ?? '{}') as Draft
}

/**
 * A server copy of `draft`, applied over the default draft, as a scope's `initial`. `bodyIssue`
 * makes it a draft whose stored body could not be opened.
 */
export function draftCopy(
  draft: Partial<Draft>,
  revision = 1,
  bodyIssue: DraftBodyIssue | null = null,
): DraftCopy {
  return {
    draft: { ...initialDraft, ...draft },
    revision,
    stored: { coverAssetId: null, media: [] },
    bodyIssue,
  }
}

interface EditorTestProviderProps {
  draft?: Partial<Draft>
  /** The scope's draft id. `null`, the default, is the new draft of `/create`. */
  draftId?: string | null
  /** Set to load the draft as one whose stored body could not be opened. */
  bodyIssue?: DraftBodyIssue
  /** What image uploads are sent with: see `test/uploads.ts` */
  uploads?: () => ImageUploadDeps
  /** The draft's images as the server listed them; complete and empty when left out */
  images?: ImageListing | null
  /** The stored row's revision; 0 is a draft the server does not hold */
  revision?: number
  children: ReactNode
}

/**
 * The real `TextEditorProvider` with one `DraftScope`, whose draft starts as the default draft
 * with `draft` applied, given as the scope's `initial` copy.
 */
export function EditorTestProvider({
  draft,
  draftId = null,
  bodyIssue,
  uploads,
  images = { images: [], complete: true },
  revision = 1,
  children,
}: EditorTestProviderProps) {
  const initial =
    draft || bodyIssue || uploads
      ? { ...draftCopy(draft ?? {}, revision, bodyIssue ?? null), images }
      : undefined
  return (
    <TextEditorProvider uploads={uploads}>
      <DraftScope draftId={draftId} initial={initial} page>
        {children}
        <DraftProbe />
      </DraftScope>
    </TextEditorProvider>
  )
}
