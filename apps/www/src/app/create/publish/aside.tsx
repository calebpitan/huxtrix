'use client'

import { useDrawableSrcs } from '@/components/images/image-session'
import { FeedPreviewCard } from '@/compositions/card/FeedPreview'
import { draftExcerpt, previewSpaceLabel } from '@/compositions/card/preview'
import { useTextEditor } from '@/compositions/editor/TextEditorProvider'
import { useChosenSpace } from '@/compositions/editor/use-spaces'

import { useDraftOpenable } from '../DraftBodyUnreadable'
import { useSignedInAuthor } from '../signed-in-author'
import { PublishPreviewButton } from './PublishPreviewButton'
import { PublishChecklist } from './checklist'
import { PublishFeedNote } from './feed-note'

export function PublishAside() {
  const { draft } = useTextEditor()
  const author = useSignedInAuthor()
  const chosen = useChosenSpace()
  const openable = useDraftOpenable()
  const [coverSrc] = useDrawableSrcs(draft.cover ? [draft.cover] : [])

  // The step itself leaves for the editor; nothing beside it acts on the draft meanwhile.
  if (!openable) return null

  return (
    <div className="sticky top-0 flex w-full flex-col">
      <section className="flex flex-col gap-4 py-2">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-sm font-semibold">In the feed</h2>
          <PublishPreviewButton />
        </div>
        <FeedPreviewCard
          author={{ name: author.name, initials: author.initials, avatarUrl: author.avatarUrl }}
          title={draft.title}
          summary={draftExcerpt(draft)}
          space={previewSpaceLabel(chosen.kind === 'chosen' ? chosen.space : undefined)}
          coverUrl={coverSrc ?? null}
        />
        <PublishFeedNote />
      </section>
      <div className="mt-10">
        <PublishChecklist />
      </div>
    </div>
  )
}
