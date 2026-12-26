'use client'

import { useLayoutEffect } from 'react'

import { useRouter } from 'next/navigation'

import { DraftConflict } from '@/compositions/drafts/DraftConflict'
import { useDraftReadOnly, useTextEditor } from '@/compositions/editor/TextEditorProvider'

import { CreateTop } from '../CreateTop'
import { useDraftOpenable } from '../DraftBodyUnreadable'
import { SaveAlert } from '../SaveAlert'
import { SaveAnnouncer } from '../SaveAnnouncer'
import { useDeletedDraftExit } from '../deleted-draft-exit'
import { usePublishedDraftExit } from '../published-draft-exit'
import { useDraftPaths } from '../use-draft-paths'
import { PublishProblemSummary } from './PublishProblemSummary'
import { PublishSpaceField } from './PublishSpaceField'
import { PublishChecklist } from './checklist'
import { PublishCoverField } from './cover-field'
import { PublishHeader } from './header'
import { PublishIntro } from './intro'
import { PublishRewardsField } from './rewards-field'
import { PublishScheduleField } from './schedule-field'
import { PublishTagsField } from './tags-field'
import { PublishVisibilityField } from './visibility-field'

/** What the step has no control for: the author, and what is written in the editor. */
const STEP_SUMMARY_FIELDS = ['author', 'title', 'body', 'media'] as const

/** After a conflict's choice, focus goes to the step's heading: the step has no editor. */
const focusStepHeading = () => {
  document.querySelector<HTMLElement>('[data-component="publish-heading"]')?.focus()
}

export function PublishStep() {
  const router = useRouter()
  const { draft } = useTextEditor()
  const paths = useDraftPaths()
  const openable = useDraftOpenable()
  // A short post has no publish step, and a draft the page cannot open must not be published from
  // here: both go back to their editor, which shows the post or the notice.
  const deleted = useDeletedDraftExit()
  const published = usePublishedDraftExit()
  const readOnly = useDraftReadOnly()
  const leave = !deleted && !published && (draft.type === 'post' || !openable)

  useLayoutEffect(() => {
    if (leave) router.replace(paths.edit)
  }, [leave, router, paths.edit])

  if (deleted || published || leave) return null

  return (
    <div className="mx-auto flex h-full min-h-0 w-full max-w-4xl flex-col overflow-y-auto xl:h-auto xl:overflow-visible">
      <CreateTop>
        <PublishHeader />
        <SaveAlert />
        <DraftConflict focusPage={focusStepHeading} />
      </CreateTop>
      <SaveAnnouncer />
      <PublishProblemSummary fields={STEP_SUMMARY_FIELDS} />
      {/* While publishing, and once published until the page has left, nothing here changes. */}
      <fieldset
        disabled={readOnly}
        className="m-0 flex min-w-0 flex-col gap-10 border-0 px-2 py-8 lg:px-28"
      >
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
      </fieldset>
    </div>
  )
}
