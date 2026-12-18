'use client'

import { useTextEditor } from '@/compositions/editor/TextEditorProvider'

import { useDraftOpenable } from './DraftBodyUnreadable'
import { ArticleContextPanel } from './article-context/panel'
import { PostContextPanel } from './post-context/panel'

/** The editor's side panel, for the draft's type; none for a draft the page cannot open. */
export function CreatorSidebar() {
  const { draft } = useTextEditor()
  const openable = useDraftOpenable()
  if (!openable) return null
  if (draft.type === 'article') return <ArticleContextPanel />
  if (draft.type === 'post') return <PostContextPanel />
  return null
}
