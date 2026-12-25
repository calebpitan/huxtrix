'use client'

import { DraftsLink } from './DraftsLink'
import { CreatePrimaryButton } from './create-primary-button'
import { DraftStatus } from './draft-status'
import { DraftTypeToggle } from './draft-type-toggle'
import { PreviewButton } from './preview-button'
import { SaveDraftButton } from './save-draft-button'

/** The editor page's header; it sticks with the notices under it (`CreateTop`). */
export function CreateHeader() {
  return (
    <header className="bg-background hidden w-full shrink-0 px-2 lg:block lg:px-0">
      <div className="flex w-full items-center gap-3 py-2">
        <DraftTypeToggle />
        <DraftsLink />

        <div className="ms-auto flex min-w-0 items-center justify-end gap-3">
          <DraftStatus />
          <PreviewButton />
          <SaveDraftButton />
          <CreatePrimaryButton />
        </div>
      </div>
    </header>
  )
}
