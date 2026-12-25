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

/** What the region last heard, and the message it holds now */
interface Heard {
  signature: string
  note: string | null
  /** Each image's line as last heard, by key */
  lines: Map<string, string | null>
  /** What the message was made of: image keys, and `NOTE` for the note */
  sources: readonly string[]
  message: string
}

const NOTE = '\u0000note'

/**
 * The surface's one live region. It is mounted with the surface, empty, and each message reaches
 * it once, as it happens: a region inserted together with its text is not reliably read. What an
 * image showed when the surface mounted is not said. Images whose lines change in one render are
 * said together, each by its name. When what the message said stops showing (a Retry, a note that
 * cleared), the region empties, so the same failure or note, shown again, is said again. The lines
 * drawn on the images are plain text.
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
  const [heard, setHeard] = useState<Heard>(() => ({
    signature,
    note,
    lines: new Map(lines.map((line) => [line.key, line.text])),
    sources: [],
    message: '',
  }))

  if (heard.signature !== signature || heard.note !== note) {
    const current = new Map(lines.map((line) => [line.key, line.text]))
    const fresh = lines.filter(
      (line) => line.text !== null && heard.lines.get(line.key) !== line.text,
    )
    const freshNote = note !== null && note !== heard.note
    let { message, sources } = heard
    if (fresh.length > 0 || freshNote) {
      message = [
        ...(freshNote ? [note] : []),
        ...fresh.map((line) => `${line.name}: ${line.text}`),
      ].join(' ')
      sources = [...(freshNote ? [NOTE] : []), ...fresh.map((line) => line.key)]
    } else if (
      sources.some((source) =>
        source === NOTE ? note !== heard.note : current.get(source) !== heard.lines.get(source),
      )
    ) {
      message = ''
      sources = []
    }
    setHeard({ signature, note, lines: current, sources, message })
  }

  return (
    <p role="status" className="sr-only">
      {heard.message}
    </p>
  )
}
