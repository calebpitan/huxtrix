'use client'

import { useCallback } from 'react'

import { useTextEditor } from '@/compositions/editor'
import { ArticleEditor } from '@/compositions/editor/ArticleEditor'

import { DraftBodyUnreadable, useDraftOpenable } from './DraftBodyUnreadable'
import { SaveAlert } from './SaveAlert'
import { SaveAnnouncer } from './SaveAnnouncer'
import { CreateHeader } from './create-header'
import { PostComposer } from './post-composer/composer'

export function PostCreator() {
  const editor = useTextEditor()
  const openable = useDraftOpenable()

  const makePost = useCallback(() => {
    if (!openable) return
    console.log('Making post of content: %s', editor.draftRef.current.body)
  }, [editor.draftRef, openable])

  editor.controller.handle('post', makePost)

  if (!openable) {
    // Only the notice: no header (type switch, word count, Preview, Save draft, Next or Post).
    return (
      <div className="mx-auto flex h-full min-h-0 w-full max-w-4xl flex-col">
        <DraftBodyUnreadable title={editor.draft.title} />
      </div>
    )
  }

  return (
    <div className="mx-auto flex h-full min-h-0 w-full max-w-4xl flex-col">
      <CreateHeader />
      <SaveAlert />
      <SaveAnnouncer />
      <div className="min-h-0 flex-1">
        {/* Keyed by the content epoch: a draft replaced by a copy is a new editor with its value. */}
        {editor.draft.type === 'post' ? (
          <PostComposer key={editor.contentEpoch} />
        ) : (
          <ArticleEditor key={editor.contentEpoch} onChange={(value) => editor.setContent(value)} />
        )}
      </div>
    </div>
  )
}
