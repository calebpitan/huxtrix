'use client'

import { useLayoutEffect } from 'react'

import { useRouter } from 'next/navigation'

import { useTextEditor } from '@/compositions/editor/TextEditorProvider'

import { useDraftOpenable } from '../DraftBodyUnreadable'
import { SaveAlert } from '../SaveAlert'
import { SaveAnnouncer } from '../SaveAnnouncer'
import { useDeletedDraftExit } from '../deleted-draft-exit'
import { useDraftPaths } from '../use-draft-paths'
import { PublishSpaceField } from './PublishSpaceField'
import { PublishChecklist } from './checklist'
import { PublishCoverField } from './cover-field'
import { PublishHeader } from './header'
import { PublishIntro } from './intro'
import { PublishRewardsField } from './rewards-field'
import { PublishScheduleField } from './schedule-field'
import { PublishTagsField } from './tags-field'
import { PublishVisibilityField } from './visibility-field'

export function PublishStep() {
  const router = useRouter()
  const { draft } = useTextEditor()
  const paths = useDraftPaths()
  const openable = useDraftOpenable()
  // A short post has no publish step, and a draft the page cannot open must not be published from
  // here: both go back to their editor, which shows the post or the notice.
  const deleted = useDeletedDraftExit()
  const leave = !deleted && (draft.type === 'post' || !openable)

  useLayoutEffect(() => {
    if (leave) router.replace(paths.edit)
  }, [leave, router, paths.edit])

  if (deleted || leave) return null

  return (
    <div className="mx-auto flex h-full min-h-0 w-full max-w-4xl flex-col overflow-y-auto xl:h-auto xl:overflow-visible">
      <PublishHeader />
      <SaveAlert />
      <SaveAnnouncer />
      <div className="flex flex-col gap-10 px-2 py-8 lg:px-28">
        <PublishIntro />
        <PublishSpaceField />
        <PublishCoverField />
        <PublishTagsField />
        <section className="flex flex-col">
          <h2 className="text-base font-bold">Options</h2>
          <div className="mt-4 border-t">
            <PublishVisibilityField />
            <PublishRewardsField />
            <PublishScheduleField />
          </div>
        </section>
        <PublishChecklist className="xl:hidden" />
      </div>
    </div>
  )
}
