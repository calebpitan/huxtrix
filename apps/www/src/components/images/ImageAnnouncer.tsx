'use client'

import { useState } from 'react'

import { IMAGE_STATUS_TEXT } from '@/components/images/ImageStatus'
import { refKey, useImageViews } from '@/components/images/image-session'
import type { ImageRef, ImageView } from '@/lib/uploads/images'

export interface AnnouncedImage {
  ref: ImageRef
  /** How the message names it: "Cover", "Image 2" */
  name: string
}

interface ImageAnnouncerProps {
  /** The images the surface shows */
  images: readonly AnnouncedImage[]
  /** A line of the surface's own (a paste's note, the gallery's overflow), said when it changes */
  note?: string | null
}

/** What an image says to a screen reader: a failure, a wait the author can act on, a cancel */
export function announcementOf(view: ImageView): string | null {
  if (view.phase !== 'upload') return null
  const upload = view.upload
  switch (upload.phase) {
    case 'failed':
    case 'waiting-for-draft':
      return upload.message
    case 'canceled':
      return IMAGE_STATUS_TEXT.canceled
    default:
      return null
  }
}

/**
 * The surface's one live region. It is mounted with the surface, empty, and each message reaches
 * it once, as it happens: a region inserted together with its text is not reliably read. What an
 * image showed when the surface mounted is not said again. The lines drawn on the images are plain
 * text.
 */
export function ImageAnnouncer({ images, note = null }: ImageAnnouncerProps) {
  const views = useImageViews(images.map((image) => image.ref))

  const occurrence = new Map<string, number>()
  const lines = images.map((image, index) => {
    const base = refKey(image.ref)
    const seen = occurrence.get(base) ?? 0
    occurrence.set(base, seen + 1)
    const view = views[index]
    return { key: `${base}#${seen}`, name: image.name, text: view ? announcementOf(view) : null }
  })
  const signature = lines.map((line) => `${line.key}=${line.text ?? ''}`).join('\n')

  // What was last heard, kept beside the message: a change is read while rendering, once.
  const [heard, setHeard] = useState(() => ({
    signature,
    note,
    lines: new Map(lines.map((line) => [line.key, line.text])),
    message: '',
  }))

  if (heard.signature !== signature || heard.note !== note) {
    let message = heard.message
    const fresh = lines.find(
      (line) => line.text !== null && heard.lines.get(line.key) !== line.text,
    )
    if (fresh?.text) message = `${fresh.name}: ${fresh.text}`
    if (note !== heard.note && note) message = note
    setHeard({
      signature,
      note,
      lines: new Map(lines.map((line) => [line.key, line.text])),
      message,
    })
  }

  return (
    <p role="status" className="sr-only">
      {heard.message}
    </p>
  )
}
