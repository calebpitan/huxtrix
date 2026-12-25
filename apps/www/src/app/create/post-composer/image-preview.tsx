'use client'

import { useRef } from 'react'

import { X } from 'lucide-react'

import { ImageStatus } from '@/components/images/ImageStatus'
import {
  refKey,
  removable,
  srcOf,
  useImageSession,
  useImageViews,
} from '@/components/images/image-session'
import { Button } from '@/components/ui/button'
import { PostMediaGallery } from '@/compositions/card/PostMediaGallery'
import { useTextEditor } from '@/compositions/editor/TextEditorProvider'

import { galleryAfterRemoving } from './gallery'

export function PostImagePreview() {
  const containerRef = useRef<HTMLDivElement>(null)
  const { draft, draftRef, updateDraft, state } = useTextEditor()
  const { images } = useImageSession()
  const views = useImageViews(draft.media)
  const editing = state.mode !== 'preview'
  if (draft.media.length === 0) return null

  const keys = occurrenceKeys(draft.media.map(refKey))

  const handleRemove = (index: number) => {
    const media = draftRef.current.media
    updateDraft({
      media: images
        ? galleryAfterRemoving(media, index, images)
        : media.filter((_, at) => at !== index),
    })
    focusAfterRemove(containerRef.current, index)
  }

  // Retry goes as the state leaves failed: focus stays with that image, on its Remove.
  const handleRetry = (uploadId: string) => {
    const index = draftRef.current.media.findIndex(
      (ref) => 'uploadId' in ref && ref.uploadId === uploadId,
    )
    containerRef.current
      ?.querySelector<HTMLButtonElement>(`[aria-label="Remove image ${index + 1}"]`)
      ?.focus()
    images?.retry(uploadId)
  }

  const handleReleasePreview = (index: number) => {
    const view = views[index]
    if (view?.phase === 'upload') images?.imageLoaded(view.uploadId)
  }

  return (
    <div ref={containerRef}>
      <PostMediaGallery
        urls={views.map(srcOf)}
        keys={keys}
        alt=""
        onImageSettled={handleReleasePreview}
        overlay={(index) => {
          const view = views[index]
          if (!view) return null
          return (
            <ImageStatus
              view={view}
              name={`image ${index + 1}`}
              onRetry={editing ? handleRetry : undefined}
              compact={draft.media.length > 1}
            />
          )
        }}
        action={
          editing
            ? (_url, index) => {
                const view = views[index]
                if (!view || !removable(view)) return null
                return (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="bg-background/80 absolute right-2 top-2 rounded-full"
                    aria-label={`Remove image ${index + 1}`}
                    data-gallery-remove
                    onClick={() => handleRemove(index)}
                  >
                    <X />
                  </Button>
                )
              }
            : undefined
        }
      />
    </div>
  )
}

/** A key per image; the same image twice gets its occurrence appended */
function occurrenceKeys(keys: string[]): string[] {
  const seen = new Map<string, number>()
  return keys.map((key) => {
    const occurrence = seen.get(key) ?? 0
    seen.set(key, occurrence + 1)
    return occurrence === 0 ? key : `${key}#${occurrence}`
  })
}

/**
 * After Remove, focus the Remove of the image that took its place, or of the one before it; with
 * none left, the composer's text.
 */
function focusAfterRemove(container: HTMLDivElement | null, index: number) {
  queueMicrotask(() => {
    const buttons = container?.querySelectorAll<HTMLButtonElement>('[data-gallery-remove]')
    const next = buttons?.[index] ?? buttons?.[index - 1]
    if (next) {
      next.focus()
      return
    }
    document.querySelector<HTMLElement>('[data-slate-editor="true"]')?.focus()
  })
}
