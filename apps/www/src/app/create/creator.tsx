'use client'

import { type ConflictClosedBy, DraftConflict } from '@/compositions/drafts/DraftConflict'
import { useTextEditor } from '@/compositions/editor'
import { ArticleEditor } from '@/compositions/editor/ArticleEditor'
import { requestEditorFocus } from '@/compositions/editor/editor-focus'

import { CreateTop } from './CreateTop'
import { DraftBodyUnreadable, useDraftOpenable } from './DraftBodyUnreadable'
import { SaveAlert } from './SaveAlert'
import { SaveAnnouncer } from './SaveAnnouncer'
import { CreateHeader } from './create-header'
import { PostComposer } from './post-composer/composer'
import { PublishProblemSummary } from './publish/PublishProblemSummary'

/** What a short post's page shows no problem beside: all but the body, which the composer shows. */
const POST_SUMMARY_FIELDS = ['author', 'title', 'space', 'cover', 'tags', 'media'] as const

export function PostCreator() {
  const editor = useTextEditor()
  const openable = useDraftOpenable()

  // After a conflict's choice, focus goes back into the editor. This device's text kept (Keep this
  // version, Keep both): the caret where it was. Replaced by the saved copy: a new editor, its caret
  // after the text in the short post, so what is typed next follows it, and at the article's top.
  const handleFocusPage = (after: ConflictClosedBy) => {
    const post = editor.session.draftRef.current.type === 'post'
    if (requestEditorFocus(after === 'kept' ? 'kept' : post ? 'end' : 'start')) return
    document
      .querySelector<HTMLElement>('[data-slate-editor="true"]')
      ?.focus({ preventScroll: true })
  }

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
      <CreateTop>
        <CreateHeader />
        <SaveAlert />
        <DraftConflict focusPage={handleFocusPage} />
      </CreateTop>
      <SaveAnnouncer />
      {editor.draft.type === 'post' ? <PublishProblemSummary fields={POST_SUMMARY_FIELDS} /> : null}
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
