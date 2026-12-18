import { insertImage } from '@platejs/media'

import type { PlateEditor } from 'platejs/react'

import { createPreview } from '@/components/images/previews'

const pending = new Set<HTMLInputElement>()

export function pickImageFiles(onFiles: (files: File[]) => void) {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = 'image/*'
  input.multiple = true
  pending.add(input)

  const release = () => pending.delete(input)
  input.addEventListener('cancel', release)
  input.addEventListener('change', () => {
    release()
    const files = input.files
    if (!files) return
    const images = [...files].filter((file) => file.type.startsWith('image/'))
    if (images.length > 0) onFiles(images)
  })

  input.click()
}

export function insertImageFiles(editor: PlateEditor) {
  pickImageFiles((files) => {
    editor.tf.focus()
    for (const file of files) {
      insertImage(editor, createPreview(file).url, { select: true })
    }
  })
}
