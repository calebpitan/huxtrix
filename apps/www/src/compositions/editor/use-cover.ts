'use client'

import { removable, srcOf, useImageSession, useImageViews } from '@/components/images/image-session'
import type { ImageRef, ImageView } from '@/lib/uploads/images'

import { useTextEditor } from './TextEditorProvider'
import { coverAfterChoosing, coverAfterRemoving } from './cover'

export interface CoverControls {
  /** The draft's cover reference, or `null` for none */
  cover: ImageRef | null
  /** What the cover is now, or `null` for none */
  view: ImageView | null
  /** The address to draw, if the cover can be drawn */
  src: string | null
  /** Whether a file may be chosen: there is a session, and the draft's body could be opened */
  canAdd: boolean
  /** Whether Remove is offered: never for a cover that may exist but cannot be shown */
  canRemove: boolean
  choose: (file: File | undefined) => void
  remove: () => void
  retry: (uploadId: string) => void
  /** The drawn image has loaded, or failed to: a ready upload's preview can go */
  imageSettled: () => void
}

/** The cover of the scope's draft, for the chip in the editor and the field on the publish step */
export function useCover(): CoverControls {
  const { draft, draftRef, updateDraft } = useTextEditor()
  const { images, canAdd } = useImageSession()
  const cover = draft.cover
  const view = useImageViews(cover ? [cover] : [])[0] ?? null

  const choose = (file: File | undefined) => {
    if (!file || !images || !canAdd) return
    const uploadId = images.add(file)
    updateDraft({ cover: coverAfterChoosing(draftRef.current.cover, uploadId, images) })
  }

  const remove = () => {
    if (!images) {
      updateDraft({ cover: null })
      return
    }
    updateDraft({ cover: coverAfterRemoving(draftRef.current.cover, images) })
  }

  const imageSettled = () => {
    if (view?.phase === 'upload') images?.imageLoaded(view.uploadId)
  }

  return {
    cover,
    view,
    src: view ? srcOf(view) : null,
    canAdd,
    canRemove: view !== null && removable(view),
    choose,
    remove,
    retry: (uploadId) => images?.retry(uploadId),
    imageSettled,
  }
}
