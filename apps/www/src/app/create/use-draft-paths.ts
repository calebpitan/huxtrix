'use client'

import { useTextEditor } from '@/compositions/editor/TextEditorProvider'

import { type CreatePaths, createPaths } from './paths'

/**
 * The nearest scope's draft's two create routes. Its id once the server holds it, else the key
 * the scope was opened with: the new draft's routes are its own address after its first save, as
 * the address bar shows (see `addressCreatedDraft`).
 */
export function useDraftPaths(): CreatePaths {
  const { draftId, scopeKey } = useTextEditor()
  return createPaths(draftId ?? scopeKey)
}
