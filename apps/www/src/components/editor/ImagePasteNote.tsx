'use client'

import { useEffect } from 'react'

import { useEditorRef, usePluginOption } from 'platejs/react'

import { ImageSessionPlugin } from './plugins/image-session-kit'

/** How long a paste's note stays */
export const PASTE_NOTE_MS = 8_000

/**
 * The line a paste or a drop leaves when it lost images, in a polite status, for a few seconds.
 * Inside the editor's `Plate`.
 */
export function ImagePasteNote() {
  const editor = useEditorRef()
  const note = usePluginOption(ImageSessionPlugin, 'note')

  useEffect(() => {
    if (!note) return
    const timer = setTimeout(() => editor.setOption(ImageSessionPlugin, 'note', null), PASTE_NOTE_MS)
    return () => clearTimeout(timer)
  }, [editor, note])

  return (
    <p role="status" className="text-muted-foreground px-6 text-sm empty:hidden lg:px-28">
      {note}
    </p>
  )
}
