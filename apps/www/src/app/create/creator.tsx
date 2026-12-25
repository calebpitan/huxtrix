'use client'

import { DraftConflict } from '@/compositions/drafts/DraftConflict'
import { useTextEditor } from '@/compositions/editor'
import { ArticleEditor } from '@/compositions/editor/ArticleEditor'

import { DraftBodyUnreadable, useDraftOpenable } from './DraftBodyUnreadable'
import { SaveAlert } from './SaveAlert'
import { SaveAnnouncer } from './SaveAnnouncer'
import { CreateHeader } from './create-header'
import { PostComposer } from './post-composer/composer'
import { focusComposerEnd } from './post-composer/focus-end'
import { PublishProblemSummary } from './publish/PublishProblemSummary'

/** What a short post's page shows no problem beside: all but the body, which the composer shows. */
const POST_SUMMARY_FIELDS = ['author', 'title', 'space', 'cover', 'tags', 'media'] as const

export function PostCreator() {
  const editor = useTextEditor()
  const openable = useDraftOpenable()

  // After a conflict's choice, focus goes into the editor: a replaced draft's new one. In the short
  // post the caret goes after the text, so what is typed next follows it; the article starts at
  // its top, where focusing the editable puts it.
  const handleFocusPage = () => {
    if (focusComposerEnd()) return
    document.querySelector<HTMLElement>('[data-slate-editor="true"]')?.focus()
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
      <CreateHeader />
      <SaveAlert />
      <DraftConflict focusPage={handleFocusPage} />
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
