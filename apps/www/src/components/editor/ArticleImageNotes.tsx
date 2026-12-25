'use client'

import { useEffect } from 'react'

import { useEditorRef, usePluginOption } from 'platejs/react'

import { ImageAnnouncer } from '@/components/images/ImageAnnouncer'

import type { PlacedUpload } from './image-uploads-in'
import { ImageSessionPlugin } from './plugins/image-session-kit'

/** How long a paste's note stays */
export const PASTE_NOTE_MS = 8_000

interface ArticleImageNotesProps {
  /** The uploads the body shows, in order, each with its place among the body's images */
  uploads: readonly PlacedUpload[]
}

/**
 * The line a paste or a drop leaves when it lost images, for a few seconds, pinned to the bottom of
 * the window so it is in sight wherever the caret is (under the writing, a long article kept it out
 * of view); and the article's one live region, which says that line and each image's failure
 * once. Inside the editor's `Plate`.
 */
export function ArticleImageNotes({ uploads }: ArticleImageNotesProps) {
  const editor = useEditorRef()
  const note = usePluginOption(ImageSessionPlugin, 'note')

  useEffect(() => {
    if (!note) return
    const timer = setTimeout(
      () => editor.setOption(ImageSessionPlugin, 'note', null),
      PASTE_NOTE_MS,
    )
    return () => clearTimeout(timer)
  }, [editor, note])

  return (
    <>
      <p className="bg-popover text-popover-foreground pointer-events-none fixed inset-x-0 bottom-6 z-40 mx-auto w-fit max-w-[calc(100%-3rem)] rounded-md px-4 py-2 text-sm shadow-md empty:hidden">
        {note}
      </p>
      <ImageAnnouncer
        images={uploads.map(({ uploadId, place }) => ({
          ref: { uploadId },
          name: `Image ${place}`,
        }))}
        note={note}
      />
    </>
  )
}
