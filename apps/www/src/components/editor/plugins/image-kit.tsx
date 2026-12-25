'use client'

import { ImagePlugin } from '@platejs/media/react'

import { ImageElement } from '@/components/editor/ImageElement'

import { ImageSessionPlugin } from './image-session-kit'

/**
 * Images in the article: an image node holds a reference the session resolves. Plate's own upload
 * on paste and its image-from-URL are off: a pasted file uploads through the session, and an image
 * by address alone is never kept (its text is).
 */
export const ImageKit = [
  ImagePlugin.withComponent(ImageElement).configure({
    options: { disableUploadInsert: true, disableEmbedInsert: true },
  }),
  ImageSessionPlugin,
]
