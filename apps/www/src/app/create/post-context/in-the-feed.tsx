'use client'

import { useDrawableSrcs } from '@/components/images/image-session'
import { Button } from '@/components/ui/button'
import { FeedPreviewCard } from '@/compositions/card/FeedPreview'
import { draftExcerpt, previewSpaceLabel } from '@/compositions/card/preview'
import { useTextEditor } from '@/compositions/editor/TextEditorProvider'
import { useChosenSpace } from '@/compositions/editor/use-spaces'

import { useSignedInAuthor } from '../signed-in-author'

export function InTheFeed() {
  const { draft, state, toggleMode } = useTextEditor()
  const author = useSignedInAuthor()
  const chosen = useChosenSpace()
  const previewing = state.mode === 'preview'
  const [coverSrc] = useDrawableSrcs(draft.cover ? [draft.cover] : [])
  const mediaSrcs = useDrawableSrcs(draft.media)

  return (
    <section className="flex flex-col gap-4 py-2">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold">In the feed</h2>
        <Button type="button" variant="ghost" size="sm" onClick={toggleMode}>
          {previewing ? 'Edit' : 'Preview'}
        </Button>
      </div>
      <FeedPreviewCard
        author={{ name: author.name, initials: author.initials, avatarUrl: author.avatarUrl }}
        title={draft.title}
        summary={draftExcerpt(draft)}
        space={previewSpaceLabel(chosen.kind === 'chosen' ? chosen.space : undefined)}
        coverUrl={coverSrc ?? null}
        media={mediaSrcs}
      />
    </section>
  )
}
