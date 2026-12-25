'use client'

import { type ChangeEvent, useRef, useState } from 'react'

import { MEDIA_LIMIT } from '@hux/content'

import { ImageIcon } from 'lucide-react'

import { ImageAnnouncer } from '@/components/images/ImageAnnouncer'
import { IMAGE_ACCEPT } from '@/components/images/accept'
import { useImageSession } from '@/components/images/image-session'
import { Button } from '@/components/ui/button'
import { useTextEditor } from '@/compositions/editor/TextEditorProvider'

import { galleryAfterAdding } from './gallery'

/** What the author reads when the picker held more images than the gallery has room for */
export function galleryFullNote(skipped: number): string {
  return `A post holds up to ${MEDIA_LIMIT} images. ${skipped} ${skipped === 1 ? "wasn't" : "weren't"} added.`
}

export function PostImageButton() {
  const inputRef = useRef<HTMLInputElement>(null)
  const { draft, draftRef, updateDraft } = useTextEditor()
  const { images, canAdd } = useImageSession()
  // Images still uploading, and failed ones not removed, hold their place in the 10.
  const full = draft.media.length >= MEDIA_LIMIT
  const [skipped, setSkipped] = useState(0)

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    const files = [...(event.target.files ?? [])]
    event.target.value = ''
    if (!images) return
    const media = galleryAfterAdding(draftRef.current.media, files, images)
    setSkipped(files.length - (media.length - draftRef.current.media.length))
    updateDraft({ media })
  }

  if (!canAdd) return null

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept={IMAGE_ACCEPT}
        multiple
        className="sr-only"
        tabIndex={-1}
        disabled={full}
        onChange={handleChange}
      />
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="rounded-full"
        aria-label={full ? 'Image limit reached' : 'Add image'}
        disabled={full}
        onClick={() => inputRef.current?.click()}
      >
        <ImageIcon />
      </Button>
      <span className="text-muted-foreground text-xs">
        {skipped > 0 ? galleryFullNote(skipped) : null}
      </span>
      <ImageAnnouncer
        images={draft.media.map((ref, index) => ({ ref, name: `Image ${index + 1}` }))}
        note={skipped > 0 ? galleryFullNote(skipped) : null}
      />
    </>
  )
}
