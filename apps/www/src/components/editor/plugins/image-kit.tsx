'use client'

import { ImagePlugin } from '@platejs/media/react'

import { ImageElement } from '@/components/editor/ImageElement'

export const ImageKit = [
  ImagePlugin.withComponent(ImageElement).configure({
    options: { disableUploadInsert: true },
  }),
]
