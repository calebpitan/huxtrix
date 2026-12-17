'use client'

import { useTextEditor } from '@/compositions/editor'

import { ArticleContextPanel } from './article-context/panel'
import { PostContextPanel } from './post-context/panel'

/** The editor's side panel, for the draft's type. */
export function CreatorSidebar() {
  const { draft } = useTextEditor()
  if (draft.type === 'article') return <ArticleContextPanel />
  if (draft.type === 'post') return <PostContextPanel />
  return null
}
